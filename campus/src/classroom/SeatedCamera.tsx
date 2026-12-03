import { useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Euler, MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { views } from './layout'

export function SeatedCamera({reset}: {reset:number}) {
  const {camera,gl,invalidate}=useThree()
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
    let pointer:number|null=null
    let lastX=0,lastY=0,startX=0,startY=0,dragged=false
    function begin(event:PointerEvent) {
      if(pointer!==null || event.button!==0 || !event.isPrimary) return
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
      if(pointer!==null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
      canvas.removeEventListener('click',suppressDragClick,true)
      canvas.removeEventListener('pointerdown',begin)
      canvas.removeEventListener('pointermove',move)
      canvas.removeEventListener('pointerup',stop)
      canvas.removeEventListener('pointercancel',stop)
      canvas.removeEventListener('lostpointercapture',stop)
    }
  },[camera,gl,invalidate,reset])
  return null
}
