import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { drawReply } from './NoteReply'
import { BackSide, BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, SRGBColorSpace } from 'three'

// Millimetres in the folded packet, with +Z toward the seated reader.
type Point = [number,number,number]
function paperGeometry(panels:Point[][]) {
  const positions:number[]=[], uv:number[]=[]
  for(const panel of panels){
    for(let i=1;i<panel.length-1;i++){
      for(const [x,y,z] of [panel[0],panel[i],panel[i+1]]){
        positions.push(x*.00090,y*.001,z*.001)
        uv.push((x+51)/102,(34-z)/68)
      }
    }
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.computeVertexNormals()
  return geometry
}

function notebookPaper(inside=false){
  const canvas=document.createElement('canvas')
  canvas.width=512
  canvas.height=342
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#f7f3de'
  ctx.fillRect(0,0,512,342)
  ctx.strokeStyle='#b5c8c6'
  ctx.lineWidth=2
  for(let y=26;y<342;y+=39){
    ctx.beginPath()
    ctx.moveTo(0,y)
    ctx.lineTo(512,y+2)
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(inside?44:79,inside?129:153)
  ctx.rotate(-.06)
  ctx.font=(inside?'bold 80':'50')+'px KaiTi, STKaiti, serif'
  ctx.fillStyle=inside?'#34404b':'#4e6271'
  if(inside){
    ctx.fillText('下课去',0,0)
    ctx.fillText('晒太阳？',28,91)
    ctx.font='44px KaiTi, STKaiti, serif'
    ctx.fillText('—— 看山',221,158)
  }else ctx.fillText('同桌收',0,0)
  ctx.restore()
  const texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return texture
}

export function FoldedNote({interactive,onActiveChange,reply,onWrite}:{interactive:boolean,onActiveChange?:(active:boolean)=>void,reply?:string,onWrite?:()=>void}){
  const paper=useMemo(()=>notebookPaper(),[])
  const message=useMemo(()=>notebookPaper(true),[])
  const replyTexture=useMemo(()=>{
    if(reply===undefined)return null
    const canvas=document.createElement('canvas')
    canvas.width=512
    canvas.height=342
    drawReply(canvas.getContext('2d')!,reply)
    const texture=new CanvasTexture(canvas)
    texture.colorSpace=SRGBColorSpace
    texture.anisotropy=4
    return texture
  },[reply])
  useEffect(()=>()=>replyTexture?.dispose(),[replyTexture])
  const spine=useRef<Group>(null)
  const progress=useRef(0), target=useRef(0), lastFrame=useRef(0)
  const invalidate=useThree(state=>state.invalidate)
  const layers=useMemo(()=>{
    const lower=paperGeometry([
      [[-50,.2,-34],[-51,.2,33],[49,.4,33],[50,.3,-33]],
      [[-51,.2,33],[49,.4,33],[49,1.65,33],[-51,1.65,33]]
    ])
    const leaf=paperGeometry([[[49,1.65,33],[-51,1.65,33],[-49,2.3,-32],[48,2.1,-32]]])
    return {lower,leaf}
  },[])
  useEffect(()=>()=>{paper.dispose();message.dispose();Object.values(layers).forEach(g=>g.dispose())},[paper,message,layers])
  function pose(t:number){
    const eased=t*t*(3-2*t)
    spine.current!.rotation.x=(Math.PI-.018)*eased
  }
  useLayoutEffect(()=>{
    if(!interactive){
      target.current=progress.current=0
      onActiveChange?.(false)
      pose(0)
      invalidate()
    }
  },[interactive,invalidate,onActiveChange])
  useFrame(()=>{
    const remaining=target.current-progress.current
    if(!remaining)return
    const now=performance.now()
    const step=Math.min(Math.abs(remaining),(now-lastFrame.current)/850)
    progress.current+=Math.sign(remaining)*step
    lastFrame.current=now
    pose(progress.current)
    if(progress.current!==target.current)invalidate()
    else if(progress.current===0)onActiveChange?.(false)
  })
  return <group name="folded-note" onClick={interactive?e=>{
    e.stopPropagation()
    if(e.delta>4)return
    if(e.object.name==='reply-leaf' && progress.current===1 && target.current===1 && onWrite){
      onWrite()
      return
    }
    target.current=1-target.current
    onActiveChange?.(target.current!==0 || progress.current!==0)
    lastFrame.current=performance.now()
    invalidate()
  }:undefined}>
    <mesh geometry={layers.lower} castShadow receiveShadow>
      <meshStandardMaterial map={message} side={DoubleSide} roughness={.98}/>
    </mesh>
    <group ref={spine} position={[0,.00165,.033]}><group position={[0,-.00165,-.033]}>
      <mesh name="reply-leaf" geometry={layers.leaf} castShadow receiveShadow><meshStandardMaterial map={replyTexture} color={replyTexture?'#ffffff':'#f7f3de'} roughness={.98}/></mesh>
      <mesh geometry={layers.leaf} castShadow receiveShadow><meshStandardMaterial side={BackSide} map={paper} roughness={.98}/></mesh>
    </group></group>
  </group>
}
