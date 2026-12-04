import {checkGomoku} from './check-gomoku.mjs'
import { spawn } from 'node:child_process'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import path from 'node:path'
import {PerspectiveCamera,Vector3} from 'three'
import {views,seatPosition,seating} from './check-layout.mjs'

const browser = process.env.CLASSROOM_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browserArgs = JSON.parse(process.env.CLASSROOM_BROWSER_ARGS || '[]')
const address = process.env.CLASSROOM_URL || 'http://127.0.0.1:5194/'
const lens=new PerspectiveCamera(views.doorway.fov,1280/720,.015,65)
lens.position.fromArray(views.doorway.eye)
lens.lookAt(new Vector3(...views.doorway.aim))
lens.updateMatrixWorld()
function screen(x,y,z) {
  const point=new Vector3(x,y,z).project(lens)
  return [Math.round((1+point.x)*640),Math.round((1-point.y)*360)]
}
const fox=seatPosition(seating.fox.row,seating.fox.column)
const profile = path.resolve('test-results','qa-profile-'+Date.now())
await mkdir(profile,{recursive:true})
const child = spawn(browser,[
  '--headless=new','--no-first-run','--disable-extensions','--remote-debugging-port=0',
  '--user-data-dir='+profile,'--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-background-networking',...browserArgs,'about:blank'
],{windowsHide:true,stdio:'ignore'})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let socket
try {
  let port
  for(let i=0;i<75&&!port;i++) {
    await sleep(200)
    try { port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0] } catch {}
  }
  if(!port) throw Error('Edge debugging endpoint unavailable')
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl)
  await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j})
  let counter=0
  const pending=new Map(), errors=[]
  socket.onmessage=e=>{
    const m=JSON.parse(e.data)
    if(m.id){const cb=pending.get(m.id);pending.delete(m.id);if(cb)cb(m)}
    if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description??'page exception')
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error') errors.push(m.params.args.map(a=>a.value??a.description).join(' '))
  }
  const send=(method,params={})=>new Promise((r,j)=>{
    const id=++counter
    pending.set(id,m=>m.error?j(Error(m.error.message)):r(m.result))
    socket.send(JSON.stringify({id,method,params}))
  })
  const evaluate=async(expression)=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value
  const capture=async(file,clip)=>{
    const {data}=await send('Page.captureScreenshot',{format:'png',clip})
    await writeFile(file,Buffer.from(data,'base64'))
    return data
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:address})
  let canvas
  for(let i=0;i<75&&!canvas;i++){await sleep(250);canvas=await evaluate("!!document.querySelector('canvas[data-engine]')")}
  if(!canvas) throw Error('Missing Three.js canvas '+(await evaluate('document.body.innerText.slice(0,700)'))+' '+errors.join(' '))
  await sleep(1300)
  if(process.argv.includes('--office')){
    await evaluate("document.querySelector('.chat-entry').click()")
    await sleep(150)
    const choose=text=>evaluate(`Array.from(document.querySelectorAll('.chat-suggestions button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`)
    await choose('十年后的你在做什么？')
    await sleep(150)
    await choose('等会儿再去。')
    await sleep(150)
    await choose('十年后的你在做什么？')
    await sleep(150)
    await choose('想啊，带我去看看。')
    for(let i=0;i<100;i++){
      if(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.includes('office-kanshan') && r.responseEnd>0)"))break
      await sleep(200)
    }
    await sleep(1500)
    if(!await evaluate("document.querySelector('.caption strong')?.textContent==='刘看山的工位'"))throw Error('Office navigation failed')
    if(!await evaluate("!!document.querySelector('[aria-label=工位对话]')"))throw Error('Office invitation did not open chat')
    await evaluate("document.querySelector('.chat-heading button').click()")
    await capture('test-results/office-workstation.png')
    for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:403,y:449,button:'left',clickCount:1})
    if(!await evaluate("!!document.querySelector('[aria-label=工位对话]')"))throw Error('Clicking foreground Kanshan did not open chat')
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='结束聊天').click()")
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:420,y:230,button:'left',buttons:1,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:352,y:316,button:'left',buttons:1})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:352,y:316,button:'left',clickCount:1})
    await sleep(400)
    await capture('test-results/office-overview.png')
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:780,deviceScaleFactor:1,mobile:false})
    await sleep(500)
    await capture('test-results/office-portrait.png')
    await evaluate("document.querySelector('.office-chat').click()")
    if(!await evaluate("!!document.querySelector('[aria-label=工位对话]')"))throw Error('Office chat did not open')
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='结束聊天').click()")
    await evaluate("document.querySelector('a.office-link').click()")
    await sleep(800)
    if(!await evaluate("!!document.querySelector('.chat-entry')"))throw Error('Return to classroom failed')
  }else if(process.argv.includes('--poetry')){
    await capture('test-results/poetry-doorway.png')
    await evaluate("Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent==='室内检查').click()")
    await sleep(900)
    await capture('test-results/poetry-room.png')
    console.log('Poetry lesson rendered',errors)
  }else if(process.argv.includes('--rps')){
    await evaluate("document.querySelector('.chat-entry').click()")
    await sleep(150)
    await evaluate("document.querySelector('[data-game=rps]').click()")
    await sleep(2200)
    for(const [hand,expected] of [['石头','平局'],['剪刀','输|我赢'],['布','你赢']]){
      await evaluate(`document.querySelector('button[aria-label="${hand}"]').click()`)
      await sleep(1700)
      const line=await evaluate("document.querySelector('.rps-speech')?.innerText")
      if(!new RegExp(expected).test(line))throw Error('Wrong outcome: '+line)
      if(!await evaluate("getComputedStyle(document.querySelector('.rps-speech')).visibility==='visible'"))throw Error('Hidden speech')
      await capture('test-results/rps-'+hand+'.png')
      console.log(hand,line)
      await evaluate("document.querySelector('button[aria-label=\"再玩一局\"]').click()")
      if(await evaluate("!!document.querySelector('.rps-speech')"))throw Error('Stale speech')
    }
  }else if(process.argv.includes('--gomoku')){
    await checkGomoku({send,evaluate,capture,sleep})
  }else{
  const doorway=await capture('test-results/lesson-doorway.png')
  await evaluate("document.querySelectorAll('button')[1].click()")
  await sleep(500)
  const inside=await capture('test-results/furniture-interior.png')
  if(inside===doorway || !(await evaluate("document.querySelectorAll('button')[1].getAttribute('aria-pressed')==='true'")))throw Error('View switch failed')
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:620,y:345})
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:620,y:345,button:'left',buttons:1,clickCount:1})
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:745,y:330,buttons:1})
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:745,y:330,button:'left'})
  await sleep(350)
  if((await capture('test-results/dragged-room.png'))===inside) throw Error('Drag failed')
  await evaluate("document.querySelectorAll('button')[2].click()")
  await sleep(650)
  const pair=await capture('test-results/doorway-check-pair.png')
  if(pair===inside || !(await evaluate("document.querySelectorAll('button')[2].getAttribute('aria-pressed')==='true'"))) throw Error('Seat inspection failed')
  await evaluate("document.querySelectorAll('button')[3].click()")
  await sleep(700)
  const seated=await capture('test-results/lesson-seated.png')
  if(seated===pair || !(await evaluate("document.querySelectorAll('button')[3].textContent==='视角回正'"))) throw Error('Seated view failed')
  await evaluate("document.querySelectorAll('button')[0].click()")
  await sleep(450)
  if((await capture('test-results/reset-room.png'))!==doorway) throw Error('Doorway reset differs from initial view')
  const clickAt=async(x,y)=>{
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})
  }
  const caption=()=>evaluate("document.querySelector('.caption strong').textContent")
  await clickAt(600,600)
  if(await caption()!=='后门远景')throw Error('Unrelated desk triggered entry')
  const otherFox=seatPosition(5,6)
  await clickAt(...screen(otherFox.x,1.05,otherFox.z+seating.chairOffset))
  if(await caption()!=='后门远景')throw Error('Background classmate triggered companion interaction')
  await clickAt(...screen(fox.x+.22,seating.deskHeight+.005,fox.z+.13))
  await sleep(350)
  if(await caption()!=='正在入座')throw Error('Fox desk did not start entry')
  await evaluate("document.querySelectorAll('button')[0].click()")
  await sleep(250)
  if(await caption()!=='后门远景')throw Error('Cancel failed')
  await evaluate("document.querySelectorAll('button')[3].click()")
  await sleep(350)
  if(await caption()!=='正在入座')throw Error('Button did not start entry')
  await evaluate("document.querySelectorAll('button')[0].click()")
  await sleep(300)
  await clickAt(...screen(fox.x,1.05,fox.z+seating.chairOffset-.04))
  await sleep(700)
  if(await caption()!=='正在入座')throw Error('Character did not start entry')
  await sleep(2700)
  const middle=await capture('test-results/look-entry-aisle.png')
  await sleep(1600)
  const approach=await capture('test-results/entry-approach.png')
  if(middle===approach)throw Error('Camera did not move')
  await sleep(1850)
  await capture('test-results/entry-window-turn.png')
  await sleep(1300)
  await capture('test-results/entry-sit-down.png')
  for(let i=0;i<25 && await caption()!=='我的座位';i++) await sleep(150)
  if(await caption()!=='我的座位')throw Error('Arrival failed')
  if(await capture('test-results/entry-arrived.png')!==seated)throw Error('Arrival did not match seated inspection')
  await sleep(400)
  if(await caption()!=='我的座位')throw Error('Stale arrival callback')
  const drag=async(x,y,dx,dy)=>{
    // 分步移动：座姿镜头按 pointermove 增量旋转，一次跳到底的合成事件会被吞掉。
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
    const steps=8
    for(let step=1;step<=steps;step++){
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.round(x+dx*step/steps),y:Math.round(y+dy*step/steps),buttons:1})
      await sleep(16)
    }
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y:y+dy,button:'left'})
    await sleep(160)
  }
  const home=async()=>{
    await evaluate("document.querySelectorAll('button')[3].click()")
    await sleep(200)
    if(await capture('test-results/look-home.png')!==seated)throw Error('Look reset failed')
  }
  const checkLimit=async(dx,dy,file)=>{
    await drag(640,350,dx,dy)
    const limit=await capture(file)
    if(limit===seated)throw Error('Look did not move')
    await drag(640,350,dx,dy)
    if(await capture('test-results/look-repeat.png')!==limit)throw Error('Look limit failed')
    await home()
  }
  await checkLimit(0,330,'test-results/lesson-desk.png')
  const emptyDesk=(await readFile('test-results/lesson-desk.png')).toString('base64')
  await clickAt(580,535)
  // One click on the chair launches the toss. No catch input during the flight.
  await sleep(590)
  if(await capture('test-results/note-thrower.png')===seated)throw Error('Chair did not trigger the throw')
  await sleep(3900)
  const folded=await capture('test-results/note-folded.png')
  if(folded===emptyDesk)throw Error('Thrown note did not reach the desk')
  await clickAt(393,468)
  await sleep(400)
  const unfolding=await capture('test-results/note-unfolding.png')
  await sleep(1550)
  const unfolded=await capture('test-results/note-open.png')
  if(unfolded===folded || unfolding===folded)throw Error('Desk note did not unfold')
  // Hit the actual lower paper mesh and inspect the ink on that surface.
  const leaf={x:343,y:517,width:55,height:28,scale:1}
  const blankInk=await capture('test-results/note-before-writing.png',leaf)
  const reply='好呀，下课在走廊等你。'
  await clickAt(362,533)
  await waitFor('.note-editor[open] textarea',2000)
  await send('Input.insertText',{text:reply})
  await capture('test-results/note-writing.png')
  await evaluate("document.querySelector('.note-editor button[type=submit]').click()")
  await sleep(350)
  if(await capture('test-results/note-after-writing.png',leaf)===blankInk)throw Error('Reply did not appear on the paper')
  await capture('test-results/note-reply.png')
  await clickAt(393,468)
  await sleep(1850)
  if(await capture('test-results/note-refolded.png')!==folded)throw Error('Desk note did not refold at its original position')
  await clickAt(393,468)
  await sleep(180)
  await clickAt(393,468)
  await sleep(1750)
  if(await capture('test-results/note-reversed.png')!==folded)throw Error('A second click mid-fold did not reverse the note')
  await clickAt(393,468)
  await sleep(1100)
  await clickAt(362,533)
  await waitFor('.note-editor[open] textarea',2000)
  if(await evaluate("document.querySelector('.note-editor textarea').value")!==reply)throw Error('Folding lost the reply')
  await send('Input.insertText',{text:'改'})
  await evaluate("document.querySelector('.note-editor button[type=button]').click()")
  await evaluate("document.querySelector('.write-note').click()")
  if(await evaluate("document.querySelector('.note-editor textarea').value")!==reply)throw Error('Cancelling replaced the saved draft')
  await evaluate("document.querySelector('.note-editor button[type=button]').click()")
  await clickAt(393,468)
  await sleep(1100)
  await home()
  await checkLimit(-600,0,'test-results/look-window-campus.png')
  await checkLimit(380,0,'test-results/look-right.png')
  await checkLimit(0,-240,'test-results/look-up.png')
  await drag(640,350,-595,-163)
  await capture('test-results/lesson-window.png')
  await home()
  const shoulder=[693,449]
  await drag(...shoulder,90,-28)
  await home()
  const [sx,sy]=shoulder
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:sx,y:sy,button:'left',buttons:1,clickCount:1})
  for(const x of [sx+55,sx])await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:sy,buttons:1})
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:sx,y:sy,button:'left',clickCount:1})
  await home()
  await clickAt(584,303)
  await sleep(300)
  if(await capture('test-results/tap-head-control.png')!==seated)throw Error('Head click triggered shoulder reaction')
  // The centre of the scarf was excluded by the old shoulder-only bounds.
  await clickAt(584,438)
  await sleep(1900)
  const turned=await capture('test-results/tap-looking-back.png')
  if(turned===seated)throw Error('Scarf tap did not turn the companion')
  await sleep(4100)
  if(!(await evaluate("!!document.querySelector('.chat-panel')")))throw Error('Chat did not stay open')
  if(!(await evaluate("document.querySelector('.chat-panel button[type=submit]').disabled")))throw Error('Empty chat submission enabled')
  async function message(text,keyboard){
    await evaluate("document.querySelector('.chat-panel input').focus()")
    await send('Input.insertText',{text})
    if(keyboard){
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13})
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    }else await evaluate("document.querySelector('.chat-panel button[type=submit]').click()")
    await sleep(150)
  }
  await message('你的红围巾暖和吗？',true)
  await message('好啊',false)
  const log=await evaluate("document.querySelector('[role=log]').innerText")
  if(!log.includes('早上骑车')||!log.includes('晒会儿太阳')||await evaluate("document.querySelectorAll('.chat-line.user').length")!==2)throw Error('Local dialogue or follow-up failed: '+log)
  await capture('test-results/classroom-chat.png')
  await evaluate("document.querySelector('.chat-heading button').click()")
  await sleep(240)
  const turningBack=await capture('test-results/turn-to-class.png')
  if(turningBack===seated || await evaluate("!!document.querySelector('.chat-panel')"))throw Error('Missing return movement after chat')
  await sleep(1900)
  if(await capture('test-results/tap-facing-board.png')!==seated)throw Error('Companion did not settle back')
  await clickAt(442,449)
  await sleep(420)
  if(await capture('test-results/tap-in-motion.png')===seated)throw Error('Second tap did not restart reaction')
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='看走廊侧').click()")
  await sleep(550)
  if(await caption()!=='右侧走廊') throw Error('Corridor inspection failed')
  await capture('test-results/lesson-corridor.png')
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='站到走廊').click()")
  await sleep(500)
  if(await caption()!=='走廊内') throw Error('Hallway inspection failed')
  await capture('test-results/lesson-hallway.png')
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='看前排同学').click()")
  await sleep(550)
  if(await caption()!=='第一排 · 侧前方') throw Error('Student side inspection failed')
  const studentSide=await capture('test-results/writer-side.png')
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='看同学背面').click()")
  await sleep(550)
  if(await caption()!=='第一排 · 后侧' || await capture('test-results/writer-back.png')===studentSide) throw Error('Student back inspection failed')
  await evaluate("document.querySelectorAll('button')[3].click()")
  await sleep(450)
  if(await capture('test-results/tap-after-leaving.png')!==seated)throw Error('Turn survived leaving the seat')
  await clickAt(...shoulder)
  await sleep(1300)
  if(await capture('test-results/tap-right-shoulder.png')===seated)throw Error('Right shoulder tap failed')
  await sleep(800)
  if(await evaluate("document.querySelectorAll('.chat-line').length")!==1)throw Error('New session did not start cleanly')
  await evaluate("document.querySelectorAll('nav button')[0].click()")
  await sleep(450)
  if(await evaluate("!!document.querySelector('.chat-panel')")||await caption()!=='后门远景')throw Error('Leaving the seat did not close chat')
  const inspectSeat=async()=>{
    await evaluate("document.querySelectorAll('nav button')[1].click()")
    await sleep(200)
    await evaluate("document.querySelectorAll('nav button')[3].click()")
  }
  async function waitFor(selector,timeout){
    const deadline=Date.now()+timeout
    while(Date.now()<deadline){
      if(await evaluate('!!document.querySelector('+JSON.stringify(selector)+')'))return
      await sleep(200)
    }
    throw Error('Missing '+selector+' at '+await caption()+' '+errors.join(' '))
  }
  await inspectSeat()
  await waitFor('.invitation',38_000)
  await capture('test-results/companion-invitation.png')
  await evaluate("document.querySelector('.invitation button').click()")
  await waitFor('.chat-log',2000)
  if(!(await evaluate("document.querySelector('.chat-log').textContent.includes('欲买桂花同载酒')")))throw Error('Invitation lost its opening question')
  await message('我抄到黑板这一步了',true)
  if(!(await evaluate("document.querySelector('.chat-log').textContent.includes('终不似')")))throw Error('Invited chat did not reply')
  await evaluate("document.querySelector('.chat-heading button').click()")
  // Shorten only the invitation delays in subsequent browser sessions.
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const originalTimeout=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>originalTimeout(fn,ms===30000?900:ms===15000?3500:ms,...args)
  `})
  async function freshSeat(){
    const oldPage=await evaluate('performance.timeOrigin')
    await send('Page.reload')
    for(let i=0;i<80 && await evaluate('performance.timeOrigin')===oldPage;i++)await sleep(100)
    await waitFor('canvas[data-engine]',20000)
    await evaluate("document.querySelectorAll('nav button')[3].click()")
    await waitFor('.invite-setting',30000)
  }
  await freshSeat()
  await waitFor('.invitation',40000)
  await evaluate("document.querySelectorAll('.invitation button')[1].click()")
  await sleep(2200)
  if(await capture('test-results/declined-invitation.png')!==seated)throw Error('Declining did not restore the seated scene')
  await inspectSeat()
  await sleep(4000)
  if(await evaluate("!!document.querySelector('.chat-panel')"))throw Error('Repeated automatic invitation')
  await evaluate("document.querySelector('.invite-setting input').click()")
  await freshSeat()
  await sleep(4000)
  if(await evaluate("document.querySelector('.invite-setting input').checked || !!document.querySelector('.chat-panel')"))throw Error('Invitation preference did not persist')
  // Compare the rendered character against this same page, excluding toolbar glyphs.
  const seatedScene={x:0,y:110,width:1280,height:510,scale:1}
  const quietBefore=await capture('test-results/quiet-before-invitation.png',seatedScene)
  await evaluate("document.querySelector('.invite-setting input').click()")
  await waitFor('.invitation',10000)
  await sleep(5800)
  if(await evaluate("!!document.querySelector('.chat-panel')") || await capture('test-results/quiet-after-invitation.png',seatedScene)!==quietBefore)throw Error('Ignoring the invitation did not restore the seated scene')
  console.log('Companion invitation: native wait, accept, reply, decline, frequency limit, preference and timeout passed')
  await send('Emulation.setDeviceMetricsOverride',{width:320,height:576,deviceScaleFactor:1,mobile:false})
  const playNote=()=>evaluate("document.querySelector('.note-demo').click()")
  await playNote()
  await sleep(740)
  await capture('test-results/portrait-note-thrower.png')
  await sleep(4200)
  const portraitFolded=await capture('test-results/portrait-note-landed.png')
  // This is the centre of the visible paper in the narrow in-app browser.
  await clickAt(159,349)
  await sleep(1800)
  if(await capture('test-results/portrait-note-read.png')===portraitFolded)throw Error('Landed note was not readable in portrait')
  await evaluate("document.querySelector('.write-note').click()")
  await waitFor('.note-editor[open] textarea',2000)
  await send('Input.insertText',{text:'下课见！'})
  await capture('test-results/portrait-note-writing.png')
  await evaluate("document.querySelector('.note-editor button[type=submit]').click()")
  await playNote()
  await sleep(6400)
  if(await capture('test-results/portrait-note-replay.png')!==portraitFolded)throw Error('Replaying after reading did not land at the same spot')
  console.log('Portrait toss: automatic landing, centred reading and replay passed')
  console.log('Seated look: four limits and four exact resets passed')
  console.log(JSON.stringify({canvas,views:8,drag:true,reset:true,seatClick:true,characterClick:true,buttonEntry:true,cancel:true,arrivalMatches:true,errors}))
  }
  if(errors.length){console.error(errors);process.exitCode=1}
  socket.send(JSON.stringify({id:++counter,method:'Browser.close'}))
} finally {socket?.close();child.kill()}
