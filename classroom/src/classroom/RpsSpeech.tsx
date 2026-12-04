import {useEffect,useLayoutEffect,useMemo,type RefObject} from 'react'
import {useFrame,useThree} from '@react-three/fiber'
import {Vector3} from 'three'
import {seating,seatPosition} from './seating'
import type {HandSign} from './PlayerHand'

const lines:Record<HandSign,readonly string[]>={
  布:['你赢啦！我的石头被你打包带走了。','你赢啦！这块石头归你保管。'],
  剪刀:['这局我赢啦！剪刀碰上硬茬了吧？','这局你输啦！我的石头可磨不动。'],
  石头:['平局！咱俩是同一座山上掉下来的吧？','平局！两块石头，大眼瞪小眼。'],
}

export function resultLine(sign:HandSign,round:number){
  return lines[sign][(round-1)%lines[sign].length]
}

export function SpeechBubble({line,anchor}:{line:string,anchor:RefObject<HTMLDivElement|null>}){
  useEffect(()=>{
    if(!('speechSynthesis' in window))return
    const voice=window.speechSynthesis.getVoices().find(v=>v.localService && /^zh(?:-|_)/i.test(v.lang))
    if(!voice)return
    const utterance=new SpeechSynthesisUtterance(line)
    utterance.voice=voice;utterance.lang=voice.lang;utterance.pitch=1.12
    window.speechSynthesis.speak(utterance)
    return ()=>window.speechSynthesis.cancel()
  },[line])
  return <div ref={anchor} className="rps-speech" role="status"><span>{line}</span></div>
}

export function SpeechAnchor({anchor}:{anchor:RefObject<HTMLDivElement|null>}){
  const point=useMemo(()=>new Vector3(),[])
  const seat=seatPosition(seating.fox.row,seating.fox.column)
  const invalidate=useThree(state=>state.invalidate)
  useLayoutEffect(()=>{invalidate()},[invalidate])
  useFrame(({camera,size})=>{
    const bubble=anchor.current
    if(!bubble)return
    camera.updateMatrixWorld()
    point.set(seat.x,1.31,seat.z+seating.chairOffset-.04).project(camera)
    const x=(point.x+1)*size.width/2, y=(1-point.y)*size.height/2
    const half=bubble.offsetWidth/2
    bubble.style.left=Math.max(half+8,Math.min(size.width-half-8,x))+'px'
    bubble.style.top=Math.max(bubble.offsetHeight+8,Math.min(size.height-65,y-8))+'px'
    bubble.style.visibility=point.z>1||point.z< -1?'hidden':'visible'
  })
  return null
}
