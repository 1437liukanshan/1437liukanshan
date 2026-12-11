import { useEffect, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Euler, Group, Quaternion, Vector3 } from 'three'

import type { GameEvent,Turn } from './gomoku'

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
const returnStart=4
const returnEnd=5.84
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

export function useShoulderTap(seated:boolean,chatting:boolean,onPassChange:(active:boolean)=>void,noteDemo:number,noteLanded:boolean,throwNote:()=>boolean,turn:Turn|undefined,onGameEvent?:(event:GameEvent)=>void,onChatReady?:()=>void,onInviteReady?:()=>void,rpsPulse=0){
  const upper=useRef<Group>(null), neck=useRef<Group>(null), scarf=useRef<Group>(null)
  const eyes=useRef<Group>(null)
  const hips=useRef<Group>(null)
  const arms=useRef<(Group|null)[]>([])
  const paws=useRef<(Group|null)[]>([])
  const started=useRef<number|null>(null)
  const lastDemo=useRef(0), released=useRef(false), landedAt=useRef<number|null>(null)
  const phase=useRef<'turning'|'chat'|'returning'|'passing'|'game'>('turning')
  const lastListeningTime=useRef(0)
  const initiatedBy=useRef<'player'|'companion'>('player')
  const invited=useRef(false)
  const spokeThisVisit=useRef(false)
  const allowInvite=!!onInviteReady
  const invalidate=useThree(state=>state.invalidate)
  function pose(t:number,expressionTime=t){
    const flinch=initiatedBy.current==='player'?movement(t,0,.14,.15,.40):0
    const body=movement(t,.24,1.22,4.40,5.55)
    const head=movement(t,.12,1.05,4.24,5.45)
    const cloth=movement(t,.32,1.36,4.54,5.75)
    const settle=movement(t,.56,1.76,4.40,5.55)
    const expressionWeight=1-ease((t-returnStart)/.24)
    const listen=expressionWeight*movement(expressionTime,2.12,2.63,2.85,3.38)
    const goodbyeNod=movement(t,4.0,4.15,4.18,4.43)
    const sitBack=movement(t,4.94,5.38,5.40,returnEnd)
    eyes.current!.scale.y=1-.82*movement(t,1.04,1.10,1.12,1.22)-.76*expressionWeight*movement(expressionTime,3.38,3.46,3.47,3.58)
    upper.current!.position.y=.016*flinch
    upper.current!.position.z=listeningOffset*settle
    const chestYaw=-1.10*body+(listeningYaw+1.10)*settle
    upper.current!.rotation.set(-.045*flinch+listeningPitch*settle+.042*sitBack,chestYaw,-.032*(body-settle),'YXZ')
    // On departure the gaze finds the board just ahead of the shoulders.
    const neckYaw=t<returnStart ? -1.89*head-(listeningYaw+1.28)*settle : -3.17*head-chestYaw
    neck.current!.rotation.set(.08*flinch+.045*head+.075*listen+.095*goodbyeNod,neckYaw,.08*head+.045*listen,'YXZ')
    hips.current!.rotation.y=-1.18*movement(t,.56,1.76,4.57,5.61)
    arms.current.forEach((arm,i)=>{
      if(!arm)return
      const reach=i===0?movement(t,.52,1.58,4.24,5.35):movement(t,.66,1.77,4.06,5.12)
      arm.scale.z=1+(armTargets[i].depthScale-1)*reach
      arm.quaternion.slerpQuaternions(identity,armTargets[i].rotation,reach)
      arm.rotateX((t<returnStart?.41:.53)*Math.sin(Math.PI*reach))
      paws.current[i]?.position.copy(armTargets[i].pawOffset).multiplyScalar(reach)
    })
    scarf.current!.position.copy(upper.current!.position)
    scarf.current!.rotation.copy(upper.current!.rotation)
    scarf.current!.rotation.y-=.13*(cloth-body)
  }
  useLayoutEffect(()=>{
    started.current=null
    released.current=false
    landedAt.current=null
    spokeThisVisit.current=false
    phase.current='turning'
    onPassChange(false)
    pose(0)
    invalidate()
  },[seated,invalidate,onPassChange])
  const gameActive=turn!==undefined
  const writeStart=useRef(0)
  const rpsStart=useRef(0)
  useLayoutEffect(()=>{if(rpsPulse){rpsStart.current=performance.now();invalidate()}},[rpsPulse,invalidate])
  useLayoutEffect(()=>{
    if(gameActive){
      phase.current='game';started.current=performance.now();initiatedBy.current='companion'
      spokeThisVisit.current=true;onPassChange(false)
    }else if(phase.current==='game'){
      lastListeningTime.current=1.78;phase.current='returning';started.current=performance.now()-returnStart*1000
    }
    invalidate()
  },[gameActive,invalidate,onPassChange])
  useLayoutEffect(()=>{if(turn==='writing')writeStart.current=performance.now();invalidate()},[turn,invalidate])
  // Turn hand-off runs on real timers, so it does not stall with the demand frame loop.
  // Kanshan turns for 1.78s, then replies ~1s after the player's move.
  useEffect(()=>{
    if(turn==='turning'){
      const id=window.setTimeout(()=>onGameEvent?.({type:'ready'}),1780)
      return ()=>window.clearTimeout(id)
    }
    if(turn==='writing'){
      const id=window.setTimeout(()=>onGameEvent?.({type:'reply'}),1000)
      return ()=>window.clearTimeout(id)
    }
  },[turn,onGameEvent])
  useLayoutEffect(()=>{
    if(lastDemo.current===noteDemo)return
    lastDemo.current=noteDemo
    if(!seated)return
    pose(0)
    released.current=false
    landedAt.current=null
    spokeThisVisit.current=true
    phase.current='passing'
    started.current=performance.now()
    onPassChange(true)
    invalidate()
  },[noteDemo,seated,invalidate,onPassChange])
  useLayoutEffect(()=>{
    if(!seated || !allowInvite || invited.current)return
    let timer:number
    function schedule(){
      window.clearTimeout(timer)
      if(document.hidden || spokeThisVisit.current || invited.current)return
      timer=window.setTimeout(()=>{
        if(document.hidden || started.current!==null || spokeThisVisit.current || invited.current)return
        invited.current=true
        initiatedBy.current='companion'
        phase.current='turning'
        started.current=performance.now()
        invalidate()
      },30_000)
    }
    const pause=()=>window.clearTimeout(timer)
    schedule()
    window.addEventListener('pointerdown',pause)
    window.addEventListener('pointerup',schedule)
    window.addEventListener('pointercancel',schedule)
    window.addEventListener('keydown',schedule)
    document.addEventListener('visibilitychange',schedule)
    return ()=>{
      pause()
      window.removeEventListener('pointerdown',pause)
      window.removeEventListener('pointerup',schedule)
      window.removeEventListener('pointercancel',schedule)
      window.removeEventListener('keydown',schedule)
      document.removeEventListener('visibilitychange',schedule)
    }
  },[seated,allowInvite,invalidate])
  useLayoutEffect(()=>{
    if(!chatting && phase.current==='chat'){
      phase.current='returning'
      started.current=performance.now()-returnStart*1000
      invalidate()
    }
  },[chatting,invalidate])
  useFrame(()=>{
    if(started.current===null)return
    const elapsed=(performance.now()-started.current)/1000
    if(phase.current==='game'){
      pose(Math.min(elapsed,1.78))
      const gesture=rpsStart.current ? (performance.now()-rpsStart.current)/1000 : 10
      if(gesture<1.2){
        arms.current[1]!.rotateX(-.45*Math.sin(Math.PI*Math.min(gesture/1.2,1))+.15*Math.sin(gesture*15))
        invalidate()
      }
      if(turn==='writing'){
        const t=(performance.now()-writeStart.current)/1000
        const lean=movement(t,0,.40,1.03,1.50)
        const stroke=movement(t,.30,.55,.60,.75)-movement(t,.75,.92,.99,1.19)
        neck.current!.rotateX(-.34*lean)
        arms.current[1]!.rotateX(-.35*lean+.09*stroke)
        arms.current[1]!.rotateY(.22*stroke)
      }
      if(elapsed<1.8 || turn==='writing')invalidate()
      return
    }
    if(phase.current==='passing'){
      const now=performance.now()
      if(released.current && noteLanded && landedAt.current===null)landedAt.current=now
      const back=landedAt.current===null?0:(now-landedAt.current)/1000
      const glance=ease(elapsed/.8)
      const chest=glance*(1-ease(back/.83))
      const head=glance*(1-ease(back/.66))
      const reach=ease((elapsed-.28)/.86)*(1-ease((elapsed-1.38)/1.02))
      upper.current!.rotation.set(-.055*chest,-.97*chest,-.045*chest,'YXZ')
      neck.current!.rotation.set(.09*head,-1.72*head,.045*head,'YXZ')
      scarf.current!.rotation.copy(upper.current!.rotation)
      hips.current!.rotation.y=-.25*chest
      const flick=movement(elapsed,.90,1.15,1.25,1.50)
      arms.current[1]!.rotation.set(.38*reach+.26*flick,-1.70*reach,-.19*reach,'YXZ')
      if(!released.current && elapsed>=1.22)released.current=throwNote()
      if(back>=.83){
        started.current=null
        phase.current='turning'
        pose(0)
        onPassChange(false)
      }else invalidate()
      return
    }
    const onReady=initiatedBy.current==='player'?onChatReady:onInviteReady
    if(onReady && phase.current==='turning' && elapsed>=1.78){
      phase.current='chat'
      onReady()
    }
    if(phase.current==='chat'){
      lastListeningTime.current=Math.min(elapsed,3.65)
      pose(lastListeningTime.current)
      if(elapsed<3.65)invalidate()
      return
    }
    const expressionTime=phase.current==='returning' ? lastListeningTime.current : elapsed
    pose(elapsed,expressionTime)
    if(elapsed>=returnEnd)started.current=null
    else invalidate()
  })
  function tap(){
    if(!seated || started.current!==null)return
    spokeThisVisit.current=true
    initiatedBy.current='player'
    phase.current='turning'
    started.current=performance.now()
    invalidate()
  }
  function passNote(){
    if(!seated || chatting || started.current!==null)return
    released.current=false
    landedAt.current=null
    spokeThisVisit.current=true
    phase.current='passing'
    started.current=performance.now()
    onPassChange(true)
    invalidate()
  }
  return {upper,neck,eyes,scarf,hips,arms,paws,tap,passNote}
}
