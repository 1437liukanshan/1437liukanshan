// 教室内「你画我猜」实机回归（Edge CDP，生产预览）。
// 覆盖：入口、邀请台词、逐笔重播、猜错继续、猜对反馈、下一题、跳过看答案、
//       重新播放、收起恢复视角、题库读取失败提示、控制台异常。
//
//   npm run preview           # 另一个终端，默认 127.0.0.1:5194
//   npm run check:drawguess:scene
//
// 截图写在 test-results/drawguess/ 下。
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { BANK_URL, parseBank } from '../src/classroom/drawguess/bank.ts'
import { planReplay } from '../src/classroom/drawguess/replay.ts'

const BASE = process.env.CLASSROOM_URL || 'http://127.0.0.1:5194/'
const BROWSER = process.env.CLASSROOM_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const STAMP = new Date().toISOString().replace(/[:.]/g, '-')
const SHOTS = path.resolve('test-results', 'drawguess', STAMP)
const PROFILE = path.resolve('test-results', 'drawguess-profile')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

await mkdir(SHOTS, { recursive: true })
await mkdir(PROFILE, { recursive: true })

const child = spawn(BROWSER, [
  '--headless=new', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0',
  '--user-data-dir=' + PROFILE, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--disable-background-networking', '--no-default-browser-check', 'about:blank'
], { windowsHide: true, stdio: 'ignore' })

let socket
try {
  let port
  for (let index = 0; index < 100 && !port; index++) {
    await sleep(200)
    try { port = (await readFile(path.join(PROFILE, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0] } catch { }
  }
  if (!port) throw Error('Edge 调试端口未就绪')
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })

  let counter = 0
  const pending = new Map()
  const errors = []
  let emptyBank = false
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.id) { const callback = pending.get(message.id); pending.delete(message.id); if (callback) callback(message) }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? '页面异常')
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '))
    }
    // 用拦截器把题库换成一空题库，验证"题库为空"的友好提示，不碰磁盘上的真实题库。
    if (message.method === 'Fetch.requestPaused') {
      const { requestId } = message.params
      if (emptyBank) {
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'content-type', value: 'application/json' }],
          body: Buffer.from(JSON.stringify({ version: 1, updatedAt: '', pages: [] })).toString('base64')
        })
      } else {
        send('Fetch.continueRequest', { requestId })
      }
    }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++counter
    pending.set(id, message => message.error ? reject(Error(message.error.message)) : resolve(message.result))
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text + ' ' + (result.exceptionDetails.exception?.description ?? ''))
    return result.result && result.result.value
  }
  const shot = async name => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(path.join(SHOTS, name), Buffer.from(data, 'base64'))
  }
  const click = selector => evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true})()`)
  const clickText = text => evaluate(`(()=>{const el=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!el)return false;el.click();return true})()`)
  const panel = () => evaluate(`document.querySelector('.drawguess-panel')?.innerText ?? ''`)
  const has = selector => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)

  async function waitFor (label, predicate, timeout = 20000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await predicate()) return true
      await sleep(150)
    }
    console.log('     超时未满足：' + label)
    return false
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: BASE })
  await sleep(3500)

  // 1. 入口
  await click('.chat-entry')
  await waitFor('对话建议',()=>has('[data-game=draw]'))
  const entryText = await evaluate(`document.querySelector('[data-game=draw]')?.textContent ?? ''`)
  check('聊天建议里有「你画我猜」入口', entryText.includes('画') && entryText.includes('猜'), entryText)
  check('与五子棋入口并列', await has('[data-game=gomoku]'))
  await shot('1-entry.png')

  await click('[data-game=draw]')
  await sleep(900)
  check('进入后出现纸面控件', await has('.drawguess-panel'))
  check('刘看山发出邀请台词', /猜猜我画的是什么？|喏，刚画的，敢不敢猜？/.test(await panel()))
  check('页脚在游戏中被收起', await evaluate(`getComputedStyle(document.querySelector('footer')).display==='none'`))
  check('游戏时不再显示五子棋入口', await evaluate(`document.querySelector('[data-game=gomoku]').offsetParent===null`))

  // 2. 逐笔重播
  check('刚进入时笔迹还在绘制', (await panel()).includes('笔尖还在纸上动'))
  await sleep(1100)
  // 截图较慢，先断言再截图，避免采样点被截图耗时推后。
  let earlyDrawing = false
  for (let attempt = 0; attempt < 8 && !earlyDrawing; attempt++) {
    earlyDrawing = (await panel()).includes('笔尖还在纸上动')
    if (!earlyDrawing) await sleep(100)
  }
  check('1.2 秒时仍在逐笔绘制（不是一次性显示）', earlyDrawing)
  await shot('2-drawing-early.png')
  // 完整题库中的长画作会超过常规界面等待时间，另计进场镜头和渲染余量。
  const bankResponse = await fetch(new URL(BANK_URL, BASE))
  if (!bankResponse.ok) throw new Error('无法读取测试题库')
  const durations = parseBank(await bankResponse.json()).map(question => planReplay(question.strokes).durationMs)
  const replayTimeout = Math.max(0, ...durations) + 10000
  check('笔迹按时间线播完', await waitFor('画完', async () => !(await panel()).includes('笔尖还在纸上动'), replayTimeout))
  check('播放结束后仍停留在猜题状态', await has('.drawguess-panel form input'))
  await shot('3-drawing-final.png')

  // 3. 猜错
  await evaluate(`document.querySelector('.drawguess-panel input').focus()`)
  await send('Input.insertText', { text: '飞碟' })
  await sleep(200)
  await click('.drawguess-panel form button')
  await sleep(400)
  const wrongText = await panel()
  check('猜错后给出反馈台词并允许继续猜',
    /不对不对，再看看。|我画得有那么抽象吗？|等一下，我还没画完呢。|再猜一次嘛。/.test(wrongText) && (await has('.drawguess-panel input')))
  check('猜错后不显示答案', !wrongText.includes('答案：'))

  // 4. 猜对
  const bank = await evaluate(`fetch('/quiz-bank/quiz-bank.json?t='+Date.now()).then(r=>r.json()).then(b=>b.pages.map(p=>p.answer))`)
  let guessedAnswer = null
  for (const answer of bank) {
    await evaluate(`document.querySelector('.drawguess-panel input').focus()`)
    await send('Input.insertText', { text: answer })
    await sleep(150)
    await click('.drawguess-panel form button')
    await sleep(500)
    if ((await panel()).includes('答案：')) { guessedAnswer = answer; break }
  }
  const rightPanel = await panel()
  check('猜对后显示答案', !!guessedAnswer && rightPanel.includes('答案：' + guessedAnswer), '答案=' + guessedAnswer)
  check('猜对后给出刘看山的反馈台词',
    /哇，这么快就猜到了？|看来我的画技还是不错的嘛。|嘘，小声点，老师还在上课呢。|可以啊，下一题我画难一点。/.test(rightPanel))
  check('猜对后出现「下一题」', await has('.drawguess-panel .drawguess-actions .primary'))
  check('猜对后不再显示输入框', !(await has('.drawguess-panel input')))
  await shot('4-guessed.png')

  // 5. 下一题
  await click('.drawguess-panel .drawguess-actions .primary')
  await sleep(700)
  const nextPanel = await panel()
  check('下一题回到邀请状态', /猜猜我画的是什么？|喏，刚画的，敢不敢猜？/.test(nextPanel))
  check('下一题重新开始逐笔绘制', nextPanel.includes('笔尖还在纸上动'))
  check('下一题输入框为空', await evaluate(`(()=>{const el=document.querySelector('.drawguess-panel input');return !!el && el.value===''})()`))
  await shot('5-next-question.png')

  // 6. 跳过看答案
  await clickText('跳过并看答案')
  await sleep(400)
  check('跳过题目显示正确答案', /答案是「.+」。/.test(await panel()))
  check('跳过题目后出现「下一题」', await has('.drawguess-panel .drawguess-actions .primary'))
  await shot('6-revealed.png')

  // 7. 重新播放
  await clickText('重新播放')
  await sleep(500)
  check('重新播放会从头重绘', (await panel()).includes('笔尖还在纸上动'))

  // 8. 收起并恢复视角
  await clickText('收起')
  await sleep(1200)
  check('收起后控件消失', !(await has('.drawguess-panel')))
  check('收起后恢复页脚', await evaluate(`getComputedStyle(document.querySelector('footer')).display!=='none'`))
  check('收起后回到我的座位视角', (await evaluate(`document.querySelector('.caption strong')?.textContent`)) === '我的座位')
  check('收起后回到原对话并保留邀请', (await has('[data-game=gomoku]')) && await evaluate(`document.querySelector('.chat-log').textContent.includes('你画，我猜')`))
  await shot('7-closed.png')

  // 9. 再次进入
  await click('[data-game=draw]')
  await sleep(900)
  check('可以再次进入你画我猜', await has('.drawguess-panel'))
  await clickText('收起')
  await sleep(600)

  // 10. 题库读取失败
  await send('Network.setBlockedURLs', { urls: ['*quiz-bank*'] })
  await click('[data-game=draw]')
  await sleep(1200)
  check('题库读取失败时给出友好提示', (await panel()).includes('题库还没准备好'))
  check('题库读取失败时仍可收起，不出现程序报错', await has('.drawguess-panel'))
  await shot('8-bank-failed.png')
  await send('Network.setBlockedURLs', { urls: [] })
  await clickText('收起')
  await sleep(400)

  // 11. 空题库：拦截题库请求返回空题库，应给出友好提示而不是报错
  emptyBank = true
  await send('Fetch.enable', { patterns: [{ urlPattern: '*quiz-bank*' }] })
  await click('[data-game=draw]')
  await sleep(1500)
  const emptyText = await panel()
  check('题库为空时给出友好提示', emptyText.includes('还没有画好的题目'), emptyText.replace(/\n/g, ' | '))
  check('空题库不出现程序报错', await has('.drawguess-panel'))
  await shot('9-bank-empty.png')
  emptyBank = false
  await send('Fetch.disable')
  await clickText('收起')
  await sleep(400)

  // 12. 窄屏（竖屏）下仍然可用
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
  await sleep(700)
  await click('[data-game=draw]')
  await sleep(1600)
  check('竖屏下控件完整显示在画面内', await evaluate(`(()=>{const r=document.querySelector('.drawguess-panel')?.getBoundingClientRect();return !!r && r.left>=0 && r.right<=390 && r.top>=0 && r.bottom<=844})()`))
  check('竖屏下草稿纸仍然渲染', await has('canvas'))
  await shot('10-portrait.png')
  await clickText('收起')
  await sleep(500)

  check('页面无脚本异常', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(failures ? `\n${failures} 项失败` : '\n全部通过')
  console.log('截图目录：' + SHOTS)
  process.exitCode = failures ? 1 : 0
} finally {
  try { socket && socket.close() } catch { }
  child.kill()
}
