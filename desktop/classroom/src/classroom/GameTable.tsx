import {useEffect,useLayoutEffect,useMemo,useRef} from 'react'
import {useFrame,useThree} from '@react-three/fiber'
import {CanvasTexture,PerspectiveCamera,SRGBColorSpace,Vector3} from 'three'
import {seating,seatPosition} from './seating'
import {views} from './layout'
import {gridSize,type Mark} from './gomoku'

const seat=seatPosition(seating.user.row,seating.user.column)
const px=1024
// A notebook page lying on the player's desk (metres). Cells are square in world space.
const pageWidth=.22,pageDepth=.28
const cell=.0135
const sx=cell*px/pageWidth          // grid pitch in texture pixels (horizontal)
const sy=cell*px/pageDepth          // grid pitch in texture pixels (vertical)
const marginX=(px-(gridSize-1)*sx)/2
const marginY=(px-(gridSize-1)*sy)/2

function drawPage(marks:Mark[]){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=px
  const c=canvas.getContext('2d')!
  c.fillStyle='#f7f3e8';c.fillRect(0,0,px,px)
  // One light squared-paper grid across the whole page; the playable board is part of it.
  c.strokeStyle='#c9d3dc';c.lineWidth=1.6
  for(let k=-2;k<=gridSize+2;k++){
    const x=marginX+k*sx
    if(x>=0&&x<=px){c.beginPath();c.moveTo(x,0);c.lineTo(x,px);c.stroke()}
    const y=marginY+k*sy
    if(y>=0&&y<=px){c.beginPath();c.moveTo(0,y);c.lineTo(px,y);c.stroke()}
  }
  // margin rule + notebook heading
  c.strokeStyle='#d9a3a3';c.lineWidth=2
  c.beginPath();c.moveTo(44,0);c.lineTo(44,px);c.stroke()
  c.beginPath();c.moveTo(0,132);c.lineTo(px,132);c.stroke()
  c.fillStyle='#9b9184';c.font='italic 24px Georgia';c.fillText('草稿本',56,116)
  // star points, kept in the light line tone
  c.fillStyle='#b3bec8'
  for(const x of [3,7,11])for(const y of [3,7,11]){
    c.beginPath();c.arc(marginX+x*sx,marginY+y*sy,4,0,2*Math.PI);c.fill()
  }
  // player draws circles, Kanshan draws crosses
  for(const m of marks){
    const x=marginX+sx*m.x,y=marginY+sy*m.y
    c.save();c.translate(x,y);c.rotate(.13*Math.sin(x+y));c.lineCap='round';c.lineWidth=7.5
    c.beginPath()
    if(m.side==='player'){
      c.strokeStyle='#2b3f5c';c.ellipse(0,0,17,19,-.17,.1,6.6)
    }else{
      c.strokeStyle='#a83b2c';c.moveTo(-15,-16);c.quadraticCurveTo(1,-2,16,16);c.moveTo(15,-16);c.lineTo(-14,17)
    }
    c.stroke();c.restore()
  }
  const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;texture.anisotropy=8
  return texture
}

export function GameTable({marks,onPlay}:{marks:Mark[],onPlay:(x:number,y:number)=>void}){
  const {camera,invalidate,size}=useThree()
  const texture=useMemo(()=>drawPage(marks),[marks])
  useEffect(()=>()=>texture.dispose(),[texture])
  // Demand rendering: repaint whenever a stone is added (player or Kanshan).
  useEffect(()=>{invalidate()},[marks,invalidate])
  const start=useRef(0)
  useLayoutEffect(()=>{start.current=performance.now();invalidate()},[invalidate])
  // Landscape: lean in and tighten the lens. Portrait: stay back so the page is not cropped.
  const portrait=size.width<size.height
  const endFov=portrait?74:38
  const endEye=useMemo(()=>portrait
    ?new Vector3().fromArray(views.seated.eye)
    :new Vector3(seat.x,1.12,views.seated.eye[2]-.16),[portrait])
  const endAim=useMemo(()=>new Vector3(seat.x,.79,seat.z+.005),[])
  const eye=useMemo(()=>new Vector3(),[])
  const aim=useMemo(()=>new Vector3(),[])
  useFrame(()=>{
    const t=Math.min(1,(performance.now()-start.current)/900),p=t*t*(3-2*t)
    const lens=camera as PerspectiveCamera
    eye.fromArray(views.seated.eye).lerp(endEye,p)
    lens.position.copy(eye)
    aim.fromArray(views.seated.aim).lerp(endAim,p)
    lens.lookAt(aim)
    lens.fov=views.seated.fov+(endFov-views.seated.fov)*p
    lens.updateProjectionMatrix()
    if(t<1)invalidate()
  })
  return <group position={[seat.x,seating.deskHeight+.004,seat.z+.005]} rotation-x={-Math.PI/2}>
    <mesh name="draft-gomoku" receiveShadow onClick={e=>{
      e.stopPropagation();if(!e.uv||e.delta>4)return
      onPlay(Math.round((e.uv.x*px-marginX)/sx),Math.round(((1-e.uv.y)*px-marginY)/sy))
    }}><planeGeometry args={[pageWidth,pageDepth]}/><meshStandardMaterial map={texture} roughness={.98}/></mesh>
  </group>
}
