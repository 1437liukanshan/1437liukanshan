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
  const capture=async(file)=>{
    const {data}=await send('Page.captureScreenshot',{format:'png'})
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
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx,y:y+dy,buttons:1})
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
  await sleep(1650)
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
  console.log('Seated look: four limits and four exact resets passed')
  console.log(JSON.stringify({canvas,views:8,drag:true,reset:true,seatClick:true,characterClick:true,buttonEntry:true,cancel:true,arrivalMatches:true,errors}))
  if(errors.length)process.exitCode=1
  socket.send(JSON.stringify({id:++counter,method:'Browser.close'}))
} finally {socket?.close();child.kill()}
