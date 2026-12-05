import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Euler, MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { views } from './layout'

export function SeatedCamera({reset,takingNote}: {reset:number,takingNote:boolean}) {
  const {camera,gl,invalidate}=useThree()
  const follow=useRef<((progress:number)=>void)|null>(null)
  const followingSince=useRef<number|null>(null)
  useLayoutEffect(()=>{
    const preset=views.seated
    const lens=camera as PerspectiveCamera
    lens.position.fromArray(preset.eye)
    lens.lookAt(new Vector3().fromArray(preset.aim))
    lens.fov=preset.fov
    lens.updateProjectionMatrix()
    invalidate()

    const canvas=gl.domElement
    const angles=new Euler().setFromQuaternion(lens.quaternion,'YXZ')
    const homeYaw=angles.y
    const rad=MathUtils.degToRad
    // On a portrait canvas, centre the receiving spot on the left of the desk.
    const portrait=MathUtils.clamp((1.35-lens.aspect)/.55,0,1)
    const paperYaw=MathUtils.lerp(homeYaw,Math.atan2(.171,.38),portrait)
    let startPitch=angles.x,startYaw=angles.y
    follow.current=p=>{
      if(p===0){startPitch=angles.x;startYaw=angles.y}
      angles.x=MathUtils.lerp(startPitch,rad(-39),p)
      angles.y=MathUtils.lerp(startYaw,paperYaw,p)
      lens.quaternion.setFromEuler(angles)
    }
    let pointer:number|null=null
    let lastX=0,lastY=0,startX=0,startY=0,dragged=false
    function begin(event:PointerEvent) {
      if(pointer!==null || event.button!==0 || !event.isPrimary) return
      followingSince.current=null
      pointer=event.pointerId
      startX=lastX=event.clientX
      startY=lastY=event.clientY
      dragged=false
      canvas.setPointerCapture(pointer)
    }
    function move(event:PointerEvent) {
      if(event.pointerId!==pointer) return
      if(Math.hypot(event.clientX-startX,event.clientY-startY)>4)dragged=true
      const sensitivity=rad(100)/Math.max(canvas.clientHeight,1)
      angles.y=MathUtils.clamp(angles.y-(event.clientX-lastX)*sensitivity,homeYaw-rad(42),homeYaw+rad(70))
      angles.x=MathUtils.clamp(angles.x-(event.clientY-lastY)*sensitivity,rad(-39),rad(17))
      lastX=event.clientX
      lastY=event.clientY
      lens.quaternion.setFromEuler(angles)
      invalidate()
    }
    function stop(event:PointerEvent) {
      if(event.pointerId===pointer) pointer=null
    }
    function suppressDragClick(event:MouseEvent){
      if(dragged)event.stopImmediatePropagation()
    }
    canvas.addEventListener('click',suppressDragClick,true)
    canvas.addEventListener('pointerdown',begin)
    canvas.addEventListener('pointermove',move)
    canvas.addEventListener('pointerup',stop)
    canvas.addEventListener('pointercancel',stop)
    canvas.addEventListener('lostpointercapture',stop)
    return ()=>{
      followingSince.current=null
      follow.current=null
      if(pointer!==null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
      canvas.removeEventListener('click',suppressDragClick,true)
      canvas.removeEventListener('pointerdown',begin)
      canvas.removeEventListener('pointermove',move)
      canvas.removeEventListener('pointerup',stop)
      canvas.removeEventListener('pointercancel',stop)
      canvas.removeEventListener('lostpointercapture',stop)
    }
  },[camera,gl,invalidate,reset])
  useLayoutEffect(()=>{
    if(!takingNote || !follow.current)return
    follow.current(0)
    followingSince.current=performance.now()
    invalidate()
  },[takingNote,invalidate])
  useFrame(()=>{
    if(followingSince.current===null)return
    const p=MathUtils.clamp((performance.now()-followingSince.current-1120)/1100,0,1)
    if(p>0)follow.current?.(p*p*(3-2*p))
    if(p<1)invalidate()
    else followingSince.current=null
  })
  return null
}
