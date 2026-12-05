import { useEffect, useMemo } from 'react'
import { CanvasTexture, Matrix4, SRGBColorSpace } from 'three'
import { seating, seatPosition } from './seating'
import { ReceivedNote } from './ReceivedNote'

function makeNotebook() {
  const canvas=document.createElement('canvas')
  canvas.width=1024; canvas.height=640
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#f5ecd7'; ctx.fillRect(0,0,1024,640)
  ctx.strokeStyle='#b6c2bd'; ctx.lineWidth=2
  for(let y=95;y<610;y+=38) {
    for(const x of [24,538]) {
      ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+457,y); ctx.stroke()
    }
  }
  ctx.fillStyle='#55565c'; ctx.font='27px KaiTi, serif'
  ctx.fillText('数学笔记　·　函数',40,63); ctx.fillText('例题',550,63)
  ctx.font='italic 23px Georgia, serif'
  ctx.fillText('f(x) = x² − 2x + 1',56,132); ctx.fillText('= (x − 1)²',112,171)
  ctx.fillText('y',694,175); ctx.fillText('x',868,374)
  ctx.beginPath(); ctx.moveTo(685,165);ctx.lineTo(685,354);ctx.lineTo(870,354)
  ctx.moveTo(675,240);ctx.quadraticCurveTo(751,472,830,234);ctx.strokeStyle='#62676a';ctx.lineWidth=3;ctx.stroke()
  const fold=ctx.createLinearGradient(497,0,527,0)
  fold.addColorStop(0,'transparent');fold.addColorStop(.48,'#af9d80');fold.addColorStop(1,'transparent')
  ctx.fillStyle=fold; ctx.fillRect(497,0,30,640)
  const texture=new CanvasTexture(canvas); texture.colorSpace=SRGBColorSpace;texture.anisotropy=4
  return texture
}
export function StudyDesk({onDraft,receipt,takingNote,onTakingChange,seated,noteInteractive,onNoteActive,reply,onWrite,gameActive,throwingBack,onThrownBack}:{
  onDraft?:()=>void,receipt:Matrix4|null,takingNote:boolean,onTakingChange:(active:boolean)=>void,seated:boolean,
  noteInteractive:boolean,onNoteActive:(active:boolean)=>void, reply:string,onWrite:()=>void, gameActive?:boolean,
  throwingBack?:number,onThrownBack?:()=>void
}) {
  const texture=useMemo(makeNotebook,[])
  useEffect(()=>()=>texture.dispose(),[texture])
  const {x,z}=seatPosition(seating.user.row,seating.user.column)
  return <group position={[x,seating.deskHeight,z]} name="user-desk-props">
    {receipt&&<ReceivedNote origin={receipt} taking={takingNote} seated={seated} onTakingChange={onTakingChange}
      interactive={noteInteractive&&seated} onNoteActive={onNoteActive} reply={reply} onWrite={onWrite}
      throwing={throwingBack??0} onThrown={onThrownBack??(()=>{})}/>}
    {!gameActive && <group onClick={onDraft?e=>{e.stopPropagation();if(e.delta<=4)onDraft()}:undefined} position={[0,0,-0.06]} rotation-y={0.04}>
      <mesh position-y={0.006} castShadow receiveShadow><boxGeometry args={[0.35,0.012,0.22]}/><meshStandardMaterial color="#d8c8aa"/></mesh>
      <mesh position-y={0.0123} rotation-x={-Math.PI/2} receiveShadow><planeGeometry args={[0.35,0.22]}/><meshStandardMaterial map={texture}/></mesh>
    </group>}
    <mesh position={[-0.246,0.024,-0.10]} rotation={[0,0.16,Math.PI/2]} scale={[1,1,1.4]} castShadow receiveShadow>
      <capsuleGeometry args={[0.023,0.101,6,16]}/><meshStandardMaterial color="#707777"/>
    </mesh>
    <group position={[-0.246,0.047,-0.10]} rotation-y={0.16}>
      <mesh><boxGeometry args={[0.103,0.002,0.004]}/><meshStandardMaterial color="#383e3e"/></mesh>
      <mesh position={[0.04,0.001,0.004]} rotation-y={-0.3}><boxGeometry args={[0.017,0.003,0.006]}/><meshStandardMaterial color="#bcb8a6" metalness={0.4}/></mesh>
    </group>
    <mesh position={[0.223,0.005,0.083]} rotation={[1.57,0,0.2]} castShadow>
      <cylinderGeometry args={[0.004,0.004,0.14,10]}/><meshStandardMaterial color="#36424b"/>
    </mesh>
  </group>
}
