import {Euler,PerspectiveCamera,Vector3} from 'three'
import {seatPosition,seating,views} from './check-layout.mjs'

export async function checkGomoku({send,evaluate,capture,sleep}){
  const text=()=>evaluate("document.querySelector('.game-controls [role=status]')?.textContent")
  async function waitTurn(prefix){
    for(let i=0;i<80;i++){if((await text())?.startsWith(prefix))return;await sleep(100)}
    throw Error('Expected '+prefix+'; saw '+await text())
  }
  async function click(x,y){
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})
  }
  const seat=seatPosition(seating.user.row,seating.user.column)
  const camera=new PerspectiveCamera(38,1280/720,.015,65)
  camera.position.set(seat.x,1.12,views.seated.eye[2]-.16);camera.lookAt(seat.x,.79,seat.z+.005);camera.updateMatrixWorld()
  const center=new Vector3(seat.x,seating.deskHeight+.004,seat.z+.005).project(camera)
  const x=(1+center.x)*640,y=(1-center.y)*360
  // Enter the actual seat, look down and pick the loose sheet on the desk.
  await evaluate("Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent==='室内检查').click()")
  await evaluate("Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent==='我的座位').click()")
  await sleep(300)
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:300,button:'left',buttons:1,clickCount:1})
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:640,y:680,buttons:1})
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:680,button:'left'})
  const seatedLens=new PerspectiveCamera(views.seated.fov,1280/720,.015,65)
  seatedLens.position.fromArray(views.seated.eye);seatedLens.lookAt(new Vector3(...views.seated.aim))
  const angles=new Euler().setFromQuaternion(seatedLens.quaternion,'YXZ');angles.x=-39*Math.PI/180
  seatedLens.quaternion.setFromEuler(angles);seatedLens.updateMatrixWorld()
  // Pick the exposed paper near its front-right corner, clear of the diary.
  const sheet=new Vector3(seat.x+.145,seating.deskHeight+.002,seat.z+.15).project(seatedLens)
  await click((1+sheet.x)*640,(1-sheet.y)*360)
  await waitTurn('轮到你');await capture('test-results/gomoku-facing.png')
  await click(x,y);await waitTurn('刘看山正在画叉');await click(x+80,y);await sleep(400)
  await capture('test-results/gomoku-writing.png');await waitTurn('轮到你')
  await capture('test-results/gomoku-reply.png')
  await click(x,y);if(!(await text()).startsWith('轮到你'))throw Error('Occupied point was accepted')
  await click(x+80,y);await waitTurn('刘看山正在画叉')
  await evaluate("document.querySelector('.game-controls button').click()")
  await evaluate("document.querySelector('.chat-entry').click()")
    await sleep(150)
    await evaluate("document.querySelector('[data-game=gomoku]').click()")
  await waitTurn('轮到你');await click(x,y);await waitTurn('刘看山正在画叉');await waitTurn('轮到你')
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false})
  await sleep(900);await capture('test-results/gomoku-portrait.png')
  console.log('Gomoku: turn, pen stroke, reply, occupied point, cancellation, restart and portrait rendering passed')
}
