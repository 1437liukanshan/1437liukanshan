import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CatmullRomCurve3, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { room, views } from './layout'
import { seating } from './seating'

const end = new Vector3().fromArray(views.seated.eye)
const seatedDirection = new Vector3().fromArray(views.seated.aim).sub(end).normalize()
const stand = views.doorway.eye[1]
const windowAisle = ((room.leftX + room.wall/2) + (end.x-seating.deskWidth/2))/2
const rearAisle = (room.depth/2-0.35 + seating.firstRowZ + (seating.rows-1)*seating.rowPitch + seating.chairOffset+0.22)/2
const walkEnd = 8.45
const duration = 9.65
// Seconds and walking speeds. Integrating the ramps keeps position and speed continuous.
const pace = [[0,0],[1,1.5],[4.55,1.5],[5.8,1.04],[6.85,1.04],[7.65,0.65],[walkEnd,0]]
function walkedDistance(seconds:number) {
  let distance=0
  for(let i=1;i<pace.length;i++) {
    const [startTime,startSpeed]=pace[i-1], [endTime,endSpeed]=pace[i]
    const span=endTime-startTime
    const u=MathUtils.clamp((seconds-startTime)/span,0,1)
    distance+=span*(startSpeed*u+(endSpeed-startSpeed)*u*u*u*(1-u/2))
    if(seconds<=endTime) break
  }
  return distance
}
const totalDistance=walkedDistance(walkEnd)
const ease=MathUtils.smoothstep

export function EntryCamera({onArrival}: {onArrival:()=>void}) {
  const {camera,invalidate}=useThree()
  const lens=camera as PerspectiveCamera
  const startedAt=useRef(0), complete=useRef(false)
  const startRotation=useRef(new Quaternion())
  const path=useMemo(()=>new CatmullRomCurve3([
    lens.position.clone(),
    new Vector3(room.rightX-.92,stand,rearAisle+0.13),
    new Vector3(0.25,stand,rearAisle+0.04),
    new Vector3(windowAisle+0.84,stand,rearAisle),
    new Vector3(windowAisle+0.23,stand,rearAisle-0.18),
    new Vector3(windowAisle,stand,rearAisle-0.68),
    new Vector3(windowAisle,stand,end.z+0.32),
    new Vector3(windowAisle+0.17,stand,end.z+0.04),
    new Vector3(end.x,stand,end.z-0.055)
  ]),[lens])
  const length=useMemo(()=>path.getLength(),[path])
  const ahead=useMemo(()=>new Vector3(),[])
  const tangent=useMemo(()=>new Vector3(),[])
  useLayoutEffect(()=>{
    startRotation.current.copy(lens.quaternion)
    startedAt.current=performance.now()
    invalidate()
  },[lens,invalidate])

  useFrame(()=>{
    if(complete.current) return
    const t=Math.min(duration,(performance.now()-startedAt.current)/1000)
    const u=Math.min(1,walkedDistance(t)/totalDistance)
    path.getPointAt(u,lens.position)
    path.getTangentAt(u,tangent)

    // Look a few paces ahead so the head starts turning before the feet round the corner.
    path.getPointAt(Math.min(1,u+1.55/length),ahead)
    ahead.sub(lens.position)
    ahead.z-=0.50
    ahead.y=0
    ahead.normalize()
    ahead.lerp(seatedDirection,ease(u,0.78,0.98)).normalize()
    const yaw=Math.atan2(-ahead.x,-ahead.z)
    const settle=ease(t,walkEnd-0.12,duration-0.08)
    const dip=ease(u,0.79,0.98)*(1-ease(t,walkEnd+0.40,duration))
    const pitch=MathUtils.lerp(MathUtils.degToRad(-6),Math.asin(seatedDirection.y),ease(u,0.73,1))-MathUtils.degToRad(6)*dip

    // One rise per step, with weight alternating between feet. Both fade as the feet stop.
    const stride=u*length/0.72
    const gait=ease(t,0.20,1.20)*(1-ease(t,6.8,walkEnd))
    const sway=0.013*gait*Math.sin(Math.PI*stride)
    lens.position.x-=tangent.z*sway
    lens.position.z+=tangent.x*sway
    lens.position.z+=0.055*settle-0.034*Math.sin(settle*Math.PI)
    lens.position.y=MathUtils.lerp(stand,end.y,settle)+0.011*gait*Math.sin(2*Math.PI*stride)
    lens.rotation.set(pitch,yaw,0,'YXZ')
    lens.quaternion.slerp(startRotation.current,1-ease(t,0,1.18))
    lens.fov=MathUtils.lerp(views.doorway.fov,views.seated.fov,ease(t,0.35,3.1))
    lens.updateProjectionMatrix()
    if(t===duration) { complete.current=true; onArrival() }
    else invalidate()
  })
  return null
}
