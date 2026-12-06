import { lazy, Suspense, useEffect, useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Classroom } from './classroom/Classroom'
import { ClassroomChat } from './classroom/ClassroomChat'
import { lessonInvitationOpening } from './classroom/classroomDialogue'
import type { ViewName } from './classroom/layout'
import { freshMatch, playTurn } from './classroom/gomoku'
import type { DiaryPhase } from './classroom/diary/store'
import { loadDrawBank } from './classroom/drawguess/bank'
import { drawReducer, initialDrawState } from './classroom/drawguess/game'
import { DrawGuessPanel } from './classroom/drawguess/DrawGuessPanel'
import {resultLine} from './classroom/RpsSpeech'
import {SceneTravel,travel} from './classroom/SceneTravel'
import {readMemory,remember} from './classroom/memory'
import './style.css'

import type { HandSign as Hand } from './classroom/PlayerHand'
const symbols:Record<Hand,string>={'石头':'✊','剪刀':'✌','布':'✋'}
const hands:Hand[]=['石头','剪刀','布']

function App() {
  const [view,setView] = useState<ViewName>(() => {
    const angle = new URLSearchParams(location.search).get('student')
    return angle === 'side' ? 'studentSide' : angle === 'back' ? 'studentBack' : 'doorway'
  })
  const [reset,setReset] = useState(0)
  const [noteDemo,setNoteDemo]=useState(0)
  const [playing,setPlaying]=useState(false)
  const [match,dispatch]=useReducer(playTurn,freshMatch)
  const [playingDraw,setPlayingDraw]=useState(false)
  const [playingRps,setPlayingRps]=useState(false)
  const [rpsPhase,setRpsPhase]=useState<'turning'|'choose'|'revealing'|'result'>('turning')
  const [playerSign,setPlayerSign]=useState<Hand>('石头')
  const [rpsPulse,setRpsPulse]=useState(0)
  useEffect(()=>{
    if(!playingRps)return
    if(rpsPhase==='turning' || rpsPhase==='revealing'){
      const id=window.setTimeout(()=>setRpsPhase(rpsPhase==='turning'?'choose':'result'),rpsPhase==='turning'?1800:1200)
      return ()=>window.clearTimeout(id)
    }
  },[playingRps,rpsPhase])
  useEffect(()=>{remember({lastVisit:'classroom'})},[])
  function startRps(){
    inspect('seated');setPlayerSign('石头');setRpsPhase('turning');setPlayingRps(true)
  }
  function chooseHand(player:Hand){
    if(rpsPhase!=='choose')return
    const memory=readMemory()
    remember({rpsPlays:memory.rpsPlays+1,rpsWins:memory.rpsWins+(player==='布'?1:0)})
    setPlayerSign(player)
    setRpsPulse(n=>n+1);setRpsPhase('revealing')
  }
  const [draw,drawDispatch]=useReducer(drawReducer,initialDrawState)
  const [diary,setDiary]=useState<DiaryPhase>('closed')
  function startGame(){
    inspect('seated');dispatch({type:'reset'});setPlaying(true)
  }
  // 你画我猜：进入时重新读取题库，退出时丢掉本轮播放。
  async function loadDrawQuestions(){
    try{drawDispatch({type:'loaded',questions:await loadDrawBank()})}
    catch(err){drawDispatch({type:'failed',message:`题库还没准备好（${(err as Error).message}）。等创作者在平板上画几道再回来吧。`})}
  }
  function startDrawGuess(){
    inspect('seated');setPlaying(false)
    drawDispatch({type:'quit'});setPlayingDraw(true);void loadDrawQuestions()
  }
  function quitDrawGuess(){
    setPlayingDraw(false);drawDispatch({type:'quit'})
  }
  function reloadDrawBank(){
    drawDispatch({type:'quit'});void loadDrawQuestions()
  }
  const [entering,setEntering] = useState(false)
  const [conversation,setConversation]=useState<'closed'|'invitation'|'invitedChat'|'tapChat'>('closed')
  const [allowInvites,setAllowInvites]=useState(()=>{
    try{return localStorage.getItem('classroom.allowInvites')!=='false'}catch{return true}
  })
  const inGame = playing || playingDraw || playingRps
  const chatting = conversation !== 'closed' && !inGame
  useEffect(()=>{
    if(conversation!=='invitation')return
    const timeout=window.setTimeout(()=>setConversation('closed'),15_000)
    return ()=>window.clearTimeout(timeout)
  },[conversation])
  function changeInvites(enabled:boolean){
    setAllowInvites(enabled)
    if(!enabled && conversation==='invitation')setConversation('closed')
    try{localStorage.setItem('classroom.allowInvites',String(enabled))}catch{/* Keep the setting for this visit. */}
  }
  function inspect(next:ViewName) {
    setPlayingRps(false)
    setPlaying(false)
    setPlayingDraw(false)
    if(next!=='seated')setConversation('closed')
    setEntering(false)
    setView(next)
    setReset(n=>n+1)
  }
  function enter() {
    if(view==='doorway') setEntering(true)
    else inspect('seated')
  }
  return <main className={[playing?'playing-gomoku':'',playingDraw?'playing-drawguess':'',playingRps?'playing-rps':'',diary!=='closed'?'diary-open':''].filter(Boolean).join(' ')||undefined}>
    <section className="scene" aria-label="教室建筑实时三维预览">
      <Classroom speechLine={playingRps && rpsPhase==='result'?resultLine(playerSign,rpsPulse):undefined} playerSign={rpsPhase==='result'?playerSign:'石头'} shaking={rpsPhase==='revealing'} rps={playingRps} rpsPulse={rpsPulse} game={playing?match:null} onStartGame={startGame} onGameEvent={dispatch} view={view} reset={reset} noteDemo={noteDemo} entering={entering} onEnter={enter} onArrival={()=>inspect('seated')}
        chatting={chatting} onChatReady={()=>setConversation('tapChat')}
        onInviteReady={allowInvites?()=>setConversation('invitation'):undefined}
        diary={diary} onDiaryPhase={setDiary}
        draw={playingDraw?draw:null} onDrawEvent={drawDispatch}/>
    </section>
    <header><span>刘看山的平行世界</span><h1>高中教室</h1></header>
    {view==='seated'&&!playing&&!playingDraw&&!playingRps&&<label className="invite-setting"><input type="checkbox" checked={allowInvites}
      onChange={e=>changeInvites(e.target.checked)}/>允许前桌主动搭话</label>}
    <footer>
      <div className="caption" aria-live="polite"><strong>{entering?'正在入座':{doorway:'后门远景',seated:'我的座位',interior:'室内检查',seating:'前后桌位置',corridor:'右侧走廊',hallway:'走廊内',studentSide:'第一排 · 侧前方',studentBack:'第一排 · 后侧'}[view]}</strong>
        <span>{conversation==='invitation'?'刘看山回头看向你':chatting?'正在和前桌说悄悄话':entering?'沿过道走向第五排':view==='doorway'?'点击戴红围巾的刘看山或他的课桌入座':view==='seated'?'拍肩聊天 · 点椅背传纸 · 点桌上纸条展开 · 拖动环顾':'拖动画面环顾教室'}</span>
      </div>
      <nav aria-label="检查视点">
        <button aria-pressed={!entering && view==='doorway'} onClick={()=>inspect('doorway')}>后门观察</button>
        <button aria-pressed={view==='interior'} onClick={()=>inspect('interior')}>室内检查</button>
        <button aria-pressed={view==='seating'} onClick={()=>inspect('seating')}>查看前后桌</button>
        <button disabled={entering} onClick={enter}>{view==='seated'?'视角回正':'我的座位'}</button>
        <button aria-pressed={view==='corridor'||view==='hallway'} onClick={()=>inspect(view==='corridor'?'hallway':'corridor')}>{view==='corridor'?'站到走廊':'看走廊侧'}</button>
        <button aria-pressed={view==='studentSide'||view==='studentBack'} onClick={()=>inspect(view==='studentSide'?'studentBack':'studentSide')}>{view==='studentSide'?'看同学背面':'看前排同学'}</button>
        <button onClick={()=>travel('office')}>去办公室</button>
      </nav>
    </footer>
    <div className="activity-buttons">
    <button hidden={playing||playingDraw||playingRps} className="note-demo" onClick={()=>{
      setConversation('closed')
      inspect('seated')
      setNoteDemo(n=>n+1)
    }}>▶ {noteDemo?'重播扔纸条':'看刘看山扔纸条'}</button>
    {view==='seated'&&!playing&&!playingDraw&&!playingRps&&!chatting&&!entering&&diary==='closed'&&<button className="diary-entry" onClick={()=>setDiary('opening')}>日记本</button>}
    {!inGame&&!chatting&&!entering&&diary==='closed'&&<button className="chat-entry" onClick={()=>{
      inspect('seated')
      setConversation('tapChat')
    }}>和刘看山聊天</button>}
    </div>
    {playingRps&&<section className="rps-tools" aria-label="石头剪刀布">
      <button className="rps-close" aria-label="收起猜拳" onClick={()=>setPlayingRps(false)}>×</button>
      {rpsPhase==='choose'&&hands.map(hand=><button key={hand} aria-label={hand} onClick={()=>chooseHand(hand)}>{symbols[hand]}</button>)}
      {rpsPhase==='result'&&<><button aria-label="再玩一局" onClick={()=>{setPlayerSign('石头');setRpsPhase('choose')}}>↻</button></>}
    </section>}
    {playing&&<section className="game-controls" aria-label="草稿纸五子棋">
      <strong>草稿纸五子棋</strong>
      <span role="status">{{turning:'刘看山转过身来',player:'轮到你 · 点交叉处画圈',writing:'刘看山正在画叉',won:'你连成了五个圈！',lost:'刘看山连成了五个叉！',draw:'这张草稿纸下满了'}[match.turn]}</span>
      <button onClick={()=>setPlaying(false)}>收起棋盘</button>
    </section>}
    {playingDraw&&<DrawGuessPanel state={draw} onGuess={text=>drawDispatch({type:'guess',text})}
      onNext={()=>drawDispatch({type:'next'})} onReveal={()=>drawDispatch({type:'reveal'})}
      onReplay={()=>drawDispatch({type:'replay'})} onQuit={quitDrawGuess} onReload={reloadDrawBank}/>}
    {conversation==='invitation'&&view==='seated'&&<section className="chat-panel invitation" aria-label="前桌搭话">
      <div className="chat-heading"><h2>刘看山</h2></div>
      <p role="status">你抄到黑板第二行了吗？我低头捡了支笔，就跟丢了。</p>
      <button onClick={()=>setConversation('invitedChat')}>一起看看</button>
      <button onClick={()=>setConversation('closed')}>等下课吧</button>
    </section>}
    {(conversation==='tapChat'||conversation==='invitedChat')&&view==='seated'&&<div hidden={inGame}><ClassroomChat
      apiScene="campus"
      onGame={{rps:startRps,gomoku:startGame,draw:startDrawGuess}}
      opening={conversation==='invitedChat'?lessonInvitationOpening:undefined}
      onEnd={()=>setConversation('closed')}/></div>}
    <SceneTravel/>
  </main>
}
const Office=lazy(()=>import('./office/Office'))
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).get('scene')==='office'
  ? <Suspense fallback={<p>正在打开办公室…</p>}><Office/></Suspense> : <App/>)
