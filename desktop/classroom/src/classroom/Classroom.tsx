import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Matrix4, PCFShadowMap, PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Architecture } from './Architecture'
import { AfternoonLight } from './AfternoonLight'
import { Campus } from './Campus'
import { ClassroomFittings } from './ClassroomFittings'
import { Furniture } from './Furniture'
import { Kanshan } from './Kanshan'
import { NoteReplyEditor } from './NoteReply'
import { StudyDesk } from './StudyDesk'
import { StudyMaterials } from './StudyMaterials'
import { FrontWallDetails } from './FrontWallDetails'
import { ReadingShelf } from './ReadingShelf'
import { LiteratureTeacher } from './ClassroomPeople'
import { EntryCamera } from './EntryCamera'
import { SeatedCamera } from './SeatedCamera'
import { seats, seating } from './seating'
import { readMemory, remember } from './memory'
import { views, type ViewName } from './layout'

import { GameTable } from './GameTable'
import type { Match,GameEvent } from './gomoku'
import { DiaryBook, DiaryCamera } from './diary/DiaryScene'
import { DiaryOverlay } from './diary/DiaryOverlay'
import type { DiaryPhase } from './diary/store'
import { DrawingTable } from './drawguess/DrawingTable'
import type { DrawEvent,DrawState } from './drawguess/game'

function InspectionCamera({ view, reset }: {view: ViewName, reset: number}) {
  const { camera, gl, invalidate } = useThree()
  useEffect(() => {
    const preset = views[view]
    const lens = camera as PerspectiveCamera
    lens.fov = preset.fov
    lens.position.fromArray(preset.eye)
    lens.updateProjectionMatrix()
    const controls = new OrbitControls(lens, gl.domElement)
    // Survey the room by looking around from a fixed inspection point.
    const direction = lens.position.clone().fromArray(preset.aim).sub(lens.position).normalize()
    controls.target.copy(lens.position).addScaledVector(direction,0.025)
    controls.enablePan = false
    controls.enableZoom = false
    controls.rotateSpeed = -0.32
    controls.minPolarAngle = 0.35
    controls.maxPolarAngle = Math.PI-0.35
    controls.update()
    const redraw = () => invalidate()
    controls.addEventListener('change', redraw)
    invalidate()
    return () => { controls.removeEventListener('change', redraw); controls.dispose() }
  }, [view, reset, camera, gl, invalidate])
  return null
}


import {PlayerHand,type HandSign} from './PlayerHand'

import {SpeechAnchor,SpeechBubble} from './RpsSpeech'

type ClassroomProps = {
  speechLine?:string,
  playerSign?:HandSign,shaking?:boolean,
  rps?:boolean,rpsPulse?:number,
  game?:Match|null,onStartGame?:()=>void,onGameEvent?:(event:GameEvent)=>void,
  view: ViewName, reset?: number, entering?: boolean, noteDemo?:number,
  onEnter?: ()=>void, onArrival?: ()=>void
  chatting?:boolean, onChatReady?:()=>void, onInviteReady?:()=>void
  diary?:DiaryPhase, onDiaryPhase?:(phase:DiaryPhase)=>void
  draw?:DrawState|null, onDrawEvent?:(event:DrawEvent)=>void
}
export function Classroom({speechLine,playerSign='石头',shaking=false,rps=false,rpsPulse=0,game,onStartGame,onGameEvent,view, reset=0, noteDemo=0, entering=false, onEnter, onArrival,chatting=false,onChatReady,onInviteReady,diary='closed',onDiaryPhase,draw,onDrawEvent}: ClassroomProps) {
  const bubble=useRef<HTMLDivElement>(null)
  const [readingNote,setReadingNote]=useState(false)
  const [passingNote,setPassingNote]=useState(false)
  const [receipt,setReceipt]=useState<Matrix4|null>(null)
  const [reply,setReply]=useState('')
  const [writing,setWriting]=useState(false)
  const [takingNote,setTakingNote]=useState(false)
  const [throwingBack,setThrowingBack]=useState(0)
  const [backLine,setBackLine]=useState('')
  const backTimer=useRef<number|undefined>(undefined)
  const [diaryQuad,setDiaryQuad]=useState<number[]|null>(null)
  const diaryOpen=diary!=='closed'
  const drawQuestion=draw?.current ?? null
  const drawOpen=!!drawQuestion
  useLayoutEffect(()=>{
    if(noteDemo){setReply('');setWriting(false);setReceipt(null);setTakingNote(false);setReadingNote(false)}
  },[noteDemo])
  useLayoutEffect(()=>{if(!readingNote || chatting || view!=='seated')setWriting(false)},[readingNote,chatting,view])
  function receiveNote(pose:Matrix4){
    remember({notesReceived:readMemory().notesReceived+1})
    setTakingNote(true)
    setReceipt(pose)
  }
  function throwNoteBack(){
    if(!receipt || takingNote)return
    setReadingNote(false)
    setThrowingBack(n=>n+1)
  }
  function noteThrownBack(){
    remember({noteBacks:readMemory().noteBacks+1})
    setReceipt(null)
    setTakingNote(false)
    setReadingNote(false)
    setThrowingBack(0)
    const lines=['接住了！','又扔回来？','你倒是看完再扔啊','哎哟，准头不错']
    setBackLine(lines[Math.floor(Math.random()*lines.length)])
    window.clearTimeout(backTimer.current)
    backTimer.current=window.setTimeout(()=>setBackLine(''),2600)
  }
  const openDraft=!rps && !game && !chatting && !readingNote && !passingNote && !takingNote && !diaryOpen && !drawOpen && view==='seated'?onStartGame:undefined
  const canEnter=view==='doorway' && !entering && !!onEnter
  return <><Canvas shadows={{type:PCFShadowMap}} dpr={[1,1.6]} camera={{near:0.015, far:65}} frameloop="demand"
    fallback={<p>此浏览器未能创建 WebGL 场景。请使用支持硬件加速的桌面浏览器。</p>}>
    <AfternoonLight/>
    {speechLine&&<SpeechAnchor anchor={bubble}/>}
    {rps&&<PlayerHand sign={playerSign} shaking={shaking}/>}
    <Campus/>
    <ClassroomFittings/>
    <group onClick={canEnter ? e=>e.stopPropagation() : undefined}><Architecture/></group>
    <group onClick={canEnter ? e=>{
      e.stopPropagation()
      const seat=e.instanceId===undefined ? undefined : seats[e.instanceId]
      if(e.delta<=4 && seat?.row===seating.fox.row && seat.column===seating.fox.column) onEnter?.()
    } : undefined}><Furniture showPair={view==='seating'}/></group>
    <Kanshan rps={rps} rpsPulse={rpsPulse} turn={rps||drawOpen?'player':game?.turn} onGameEvent={onGameEvent} onEnter={canEnter ? onEnter : undefined} seated={view==='seated' && !entering && !diaryOpen}
      chatting={chatting} noteDemo={noteDemo} readingNote={readingNote} passingNote={passingNote} noteLanded={!!receipt && !takingNote} onPassChange={setPassingNote}
      onReceiveNote={receipt?undefined:receiveNote} onChatReady={onChatReady} onInviteReady={rps||game||drawOpen||diaryOpen||readingNote||passingNote||takingNote?undefined:onInviteReady}/>
    <StudyDesk onDraft={openDraft} receipt={receipt} takingNote={takingNote} onTakingChange={setTakingNote}
      seated={view==='seated' && !entering} noteInteractive={!rps && !game && !drawOpen && !chatting && !takingNote} onNoteActive={setReadingNote} reply={reply} onWrite={()=>setWriting(true)} gameActive={!!game||drawOpen||diaryOpen||view==='seated'}
      throwingBack={throwingBack} onThrownBack={noteThrownBack}/>
    <StudyMaterials onDraft={openDraft}/><FrontWallDetails/><ReadingShelf/><LiteratureTeacher/>
    {!rps&&!game&&!drawOpen&&<DiaryBook open={diaryOpen}
      interactive={view==='seated'&&!entering&&!chatting&&!readingNote&&!passingNote&&!takingNote&&!diaryOpen}
      onOpen={()=>onDiaryPhase?.('opening')}/>}
    {entering && onArrival ? <EntryCamera onArrival={onArrival}/> :
      diaryOpen ? <DiaryCamera phase={diary} onPhase={p=>onDiaryPhase?.(p)} onQuad={setDiaryQuad}/> :
      drawOpen ? <DrawingTable question={drawQuestion} replay={draw?.replay ?? 0} onDrawn={()=>onDrawEvent?.({type:'drawn'})}/> :
      game ? <GameTable marks={game.marks} onPlay={(x,y)=>onGameEvent?.({type:'play',x,y})}/> :
      view==='seated' ? <SeatedCamera reset={reset} takingNote={takingNote}/> : <InspectionCamera view={view} reset={reset}/>}
  </Canvas>
    {speechLine&&<SpeechBubble line={speechLine} anchor={bubble}/>}
    {diary==='writing'&&<DiaryOverlay quad={diaryQuad} onExit={()=>onDiaryPhase?.('closing')}/>}
    {!rps && !game && readingNote && view==='seated' && !chatting && <button className="write-note" onClick={()=>setWriting(true)}>{reply?'修改回信':'写回信'}</button>}
    {!rps && !game && view==='seated' && !!receipt && !takingNote && !chatting && <button className="throw-back" onClick={throwNoteBack}>扔回去</button>}
    {backLine&&<div className="note-back-bubble" role="status"><strong>刘看山</strong>{backLine}</div>}
    {!rps && !game && writing && readingNote && <NoteReplyEditor initial={reply} onClose={()=>setWriting(false)} onSave={text=>{setReply(text);setWriting(false)}}/>}
  </>
}
