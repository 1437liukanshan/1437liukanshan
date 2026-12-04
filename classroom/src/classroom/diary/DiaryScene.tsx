import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector3 } from 'three'
import { seating, seatPosition } from '../seating'
import { views } from '../layout'
import type { DiaryPhase } from './store'

const seat=seatPosition(seating.user.row,seating.user.column)
const pageY=seating.deskHeight+0.020
const PAGE={w:0.208,d:0.25,yaw:0.05}
const EYE=new Vector3(seat.x,1.11,views.seated.eye[2]-0.27)
const AIM=new Vector3(seat.x,0.78,seat.z-0.008)
const FOV=40
const OPEN_MS=900,CLOSE_MS=700

function pageCorners(){
  const hw=PAGE.w/2,hd=PAGE.d/2,c=Math.cos(PAGE.yaw),s=Math.sin(PAGE.yaw)
  const p=(lx:number,lz:number)=>new Vector3(seat.x+lx*c-lz*s,pageY,seat.z-0.008+lx*s+lz*c)
  return [p(-hw,-hd),p(hw,-hd),p(hw,hd),p(-hw,hd)]
}

export function DiaryBook({interactive,open,onOpen}:{interactive:boolean,open:boolean,onOpen:()=>void}){
  const [hover,setHover]=useState(false)
  const lift=hover&&interactive?0.004:0
  return <group name="diary-book" position={[seat.x,seating.deskHeight+0.001,seat.z]} rotation-y={PAGE.yaw}>
    <mesh position-y={0.009+lift} castShadow receiveShadow
      onClick={interactive?e=>{e.stopPropagation();if(e.delta<=4)onOpen()}:undefined}
      onPointerOver={interactive?e=>{e.stopPropagation();setHover(true)}:undefined}
      onPointerOut={interactive?()=>setHover(false):undefined}>
      <boxGeometry args={[0.226,0.018,0.262]}/>
      <meshStandardMaterial color="#6b4a36" roughness={0.8}
        emissive="#4a3324" emissiveIntensity={hover&&interactive?0.4:0}/>
    </mesh>
    {!open&&<mesh position-y={0.021+lift} castShadow receiveShadow>
      <boxGeometry args={[0.212,0.008,0.248]}/>
      <meshStandardMaterial color="#efe6d2" roughness={0.95}/>
    </mesh>}
    {!open&&<mesh position={[0.114,0.03+lift,0.055]} castShadow>
      <boxGeometry args={[0.012,0.046,0.15]}/>
      <meshStandardMaterial color="#b8452f" roughness={0.7}/>
    </mesh>}
  </group>
}

// Drives the desk-side camera while the diary is open, then reports the projected page quad.
export function DiaryCamera({phase,onPhase,onQuad}:{phase:DiaryPhase,onPhase:(p:DiaryPhase)=>void,onQuad:(q:number[]|null)=>void}){
  const {camera,size,invalidate}=useThree()
  const started=useRef(0),lastKey=useRef('')
  useEffect(()=>{started.current=performance.now();invalidate()},[phase,invalidate])
  useEffect(()=>{invalidate()},[size,invalidate])
  const from=useMemo(()=>new Vector3().fromArray(views.seated.eye),[])
  const fromAim=useMemo(()=>new Vector3().fromArray(views.seated.aim),[])
  const corners=useMemo(pageCorners,[])
  useFrame(()=>{
    const lens=camera as PerspectiveCamera
    const now=performance.now()
    let t=1
    if(phase==='opening')t=Math.min(1,(now-started.current)/OPEN_MS)
    else if(phase==='closing')t=1-Math.min(1,(now-started.current)/CLOSE_MS)
    const e=t*t*(3-2*t)
    lens.position.copy(from).lerp(EYE,e)
    lens.lookAt(fromAim.clone().lerp(AIM,e))
    lens.fov=views.seated.fov+(FOV-views.seated.fov)*e
    lens.updateProjectionMatrix()
    if(phase==='writing'){
      lens.updateMatrixWorld(true)
      const quad:number[]=[]
      for(const c of corners){
        const v=c.clone().project(lens)
        quad.push((v.x+1)/2*size.width,(1-v.y)/2*size.height)
      }
      const key=quad.map(n=>Math.round(n)).join(',')
      if(key!==lastKey.current){lastKey.current=key;onQuad(quad)}
    }
    if(phase==='opening'&&t<1)invalidate()
    if(phase==='opening'&&t>=1)onPhase('writing')
    if(phase==='closing'){
      if(t>0)invalidate()
      else onPhase('closed')
    }
  })
  return null
}
