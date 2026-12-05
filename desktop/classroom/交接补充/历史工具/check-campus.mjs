import { spawn } from 'node:child_process'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import path from 'node:path'
const profile = path.resolve('work','qa-profile-'+Date.now())
await mkdir(profile,{recursive:true})
const child = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[
  '--headless=new','--no-first-run','--disable-extensions','--remote-debugging-port=0',
  '--user-data-dir='+profile,'--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-background-networking','about:blank'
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
  await send('Page.navigate',{url:'http://127.0.0.1:5194'})
  let canvas
  for(let i=0;i<75&&!canvas;i++){await sleep(250);canvas=await evaluate("!!document.querySelector('canvas[data-engine]')")}
  if(!canvas) throw Error('Missing Three.js canvas '+(await evaluate('document.body.innerText.slice(0,700)'))+' '+errors.join(' '))
  await sleep(1300)
  const doorway=await capture('outputs/classroom/campus-doorway.png')
  await evaluate("document.querySelectorAll('button')[1].click()")
  await sleep(500)
  const inside=await capture('work/furniture-interior.png')
  if(inside===doorway || !(await evaluate("document.querySelectorAll('button')[1].getAttribute('aria-pressed')==='true'")))throw Error('View switch failed')
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:620,y:345})
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:620,y:345,button:'left',buttons:1,clickCount:1})
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:745,y:330,buttons:1})
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:745,y:330,button:'left'})
  await sleep(350)
  if((await capture('work/dragged-room.png'))===inside) throw Error('Drag failed')
  await evaluate("document.querySelectorAll('button')[2].click()")
  await sleep(650)
  const pair=await capture('work/doorway-check-pair.png')
  if(pair===inside || !(await evaluate("document.querySelectorAll('button')[2].getAttribute('aria-pressed')==='true'"))) throw Error('Seat inspection failed')
  await evaluate("document.querySelectorAll('button')[3].click()")
  await sleep(700)
  const seated=await capture('outputs/classroom/campus-seated.png')
  if(seated===pair || !(await evaluate("document.querySelectorAll('button')[3].textContent==='视角回正'"))) throw Error('Seated view failed')
  await evaluate("document.querySelectorAll('button')[0].click()")
  await sleep(450)
  if((await capture('work/reset-room.png'))!==doorway) throw Error('Doorway reset differs from initial view')
  const clickAt=async(x,y)=>{
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})
  }
  const caption=()=>evaluate("document.querySelector('.caption strong').textContent")
  await clickAt(600,600)
  if(await caption()!=='后门远景')throw Error('Unrelated desk triggered entry')
  await clickAt(236,392)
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
  await clickAt(168,356)
  await sleep(700)
  if(await caption()!=='正在入座')throw Error('Character did not start entry')
  await sleep(2700)
  const middle=await capture('work/look-entry-aisle.png')
  await sleep(1600)
  const approach=await capture('work/entry-approach.png')
  if(middle===approach)throw Error('Camera did not move')
  await sleep(1850)
  await capture('work/entry-window-turn.png')
  await sleep(1300)
  await capture('work/entry-sit-down.png')
  for(let i=0;i<25 && await caption()!=='我的座位';i++) await sleep(150)
  if(await caption()!=='我的座位')throw Error('Arrival failed')
  if(await capture('work/entry-arrived.png')!==seated)throw Error('Arrival did not match seated inspection')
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
    if(await capture('work/look-home.png')!==seated)throw Error('Look reset failed')
  }
  const checkLimit=async(dx,dy,file)=>{
    await drag(640,350,dx,dy)
    const limit=await capture(file)
    if(limit===seated)throw Error('Look did not move')
    await drag(640,350,dx,dy)
    if(await capture('work/look-repeat.png')!==limit)throw Error('Look limit failed')
    await home()
  }
  await checkLimit(0,330,'work/look-desk-campus.png')
  await checkLimit(-600,0,'work/look-window-campus.png')
  await checkLimit(380,0,'work/look-right.png')
  await checkLimit(0,-240,'work/look-up.png')
  await drag(640,350,-595,-163)
  await capture('outputs/classroom/campus-window.png')
  await home()
  console.log('Seated look: four limits and four exact resets passed')
  console.log(JSON.stringify({canvas,views:4,drag:true,reset:true,seatClick:true,characterClick:true,buttonEntry:true,cancel:true,arrivalMatches:true,errors}))
  if(errors.length)process.exitCode=1
  socket.send(JSON.stringify({id:++counter,method:'Browser.close'}))
} finally {socket?.close();child.kill()}
