import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Euler, Group, Quaternion, Vector3 } from 'three'

function ease(t:number){
  const u=Math.min(1,Math.max(0,t))
  return u*u*(3-2*u)
}

// Elapsed seconds from contact. The head leads the shoulders in both directions.
function movement(t:number,start:number,end:number,back:number,finish:number){
  return ease((t-start)/(end-start))*(1-ease((t-back)/(finish-back)))
}

// Coordinates are relative to the seated fox. Aim the existing sleeve from its
// shoulder, so the centre of each paw rests a paw's thickness above the wood.
const listeningYaw=-2.69
const listeningPitch=-.10
const listeningOffset=.012
const inverseChest=new Quaternion().setFromEuler(new Euler(listeningPitch,listeningYaw,0,'YXZ')).invert()
const identity=new Quaternion()
const armTargets=[-1,1].map(side=>{
  const shoulder=new Vector3(side*.137,.36,0)
  const rest=new Vector3(side*.001,-.038,-.263)
  const pawX=-side*(side<0?.113:.104)
  const toRail=new Vector3(pawX,.437,.214-listeningOffset)
    .applyQuaternion(inverseChest).sub(shoulder)
  const depthScale=Math.sqrt(toRail.lengthSq()-rest.x**2-rest.y**2)/Math.abs(rest.z)
  rest.z*=depthScale
  const rotation=new Quaternion().setFromUnitVectors(rest.normalize(),toRail.normalize())
  // Let the cuff clear the plywood before the paw curls over its near edge.
  const pawOffset=new Vector3(0,-.034,.031).applyQuaternion(inverseChest)
    .applyQuaternion(rotation.clone().invert())
  pawOffset.z/=depthScale
  return {depthScale,rotation,pawOffset}
})

export function useShoulderTap(seated:boolean,chatting:boolean,onChatReady?:()=>void){
  const upper=useRef<Group>(null), neck=useRef<Group>(null), scarf=useRef<Group>(null)
  const eyes=useRef<Group>(null)
  const hips=useRef<Group>(null)
  const arms=useRef<(Group|null)[]>([])
  const paws=useRef<(Group|null)[]>([])
  const started=useRef<number|null>(null)
  const phase=useRef<'turning'|'chat'|'returning'>('turning')
  const invalidate=useThree(state=>state.invalidate)
  function pose(t:number){
    const flinch=movement(t,0,.14,.15,.40)
    const body=movement(t,.24,1.22,4.35,5.28)
    const head=movement(t,.12,1.05,4.15,5.15)
    const cloth=movement(t,.32,1.36,4.43,5.37)
    const settle=movement(t,.56,1.76,4.04,5.03)
    const listen=movement(t,2.12,2.63,2.85,3.38)
    eyes.current!.scale.y=1-.82*movement(t,1.04,1.10,1.12,1.22)-.76*movement(t,3.38,3.46,3.47,3.58)
    upper.current!.position.y=.016*flinch
    upper.current!.position.z=listeningOffset*settle
    upper.current!.rotation.set(-.045*flinch+listeningPitch*settle,-1.10*body+(listeningYaw+1.10)*settle,-.032*(body-settle),'YXZ')
    neck.current!.rotation.set(.08*flinch+.045*head+.075*listen,-1.89*head-(listeningYaw+1.28)*settle,.08*head+.045*listen,'YXZ')
    hips.current!.rotation.y=-1.18*settle
    arms.current.forEach((arm,i)=>{
      if(!arm)return
      const reach=i===0?movement(t,.52,1.58,4.02,4.98):movement(t,.66,1.77,4.1,5.02)
      arm.scale.z=1+(armTargets[i].depthScale-1)*reach
      arm.quaternion.slerpQuaternions(identity,armTargets[i].rotation,reach)
      arm.rotateX(.41*Math.sin(Math.PI*reach))
      paws.current[i]?.position.copy(armTargets[i].pawOffset).multiplyScalar(reach)
    })
    scarf.current!.position.copy(upper.current!.position)
    scarf.current!.rotation.copy(upper.current!.rotation)
    scarf.current!.rotation.y-=.13*(cloth-body)
  }
  useLayoutEffect(()=>{
    started.current=null
    phase.current='turning'
    pose(0)
    invalidate()
  },[seated,invalidate])
  useLayoutEffect(()=>{
    if(!chatting && phase.current==='chat'){
      phase.current='returning'
      started.current=performance.now()-4000
      invalidate()
    }
  },[chatting,invalidate])
  useFrame(()=>{
    if(started.current===null)return
    const elapsed=(performance.now()-started.current)/1000
    if(onChatReady && phase.current==='turning' && elapsed>=1.78){
      phase.current='chat'
      onChatReady()
    }
    if(phase.current==='chat'){
      pose(Math.min(elapsed,3.65))
      if(elapsed<3.65)invalidate()
      return
    }
    pose(elapsed)
    if(elapsed>=5.37)started.current=null
    else invalidate()
  })
  function tap(){
    if(!seated || started.current!==null)return
    phase.current='turning'
    started.current=performance.now()
    invalidate()
  }
  return {upper,neck,eyes,scarf,hips,arms,paws,tap}
}
