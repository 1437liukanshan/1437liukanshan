import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Classroom } from './classroom/Classroom'
import { ClassroomChat } from './classroom/ClassroomChat'
import { createCampusChatClient } from './classroom/campusChatClient'
import type { ViewName } from './classroom/layout'
import './style.css'

const campusChat = createCampusChatClient()

function App() {
  const [view,setView] = useState<ViewName>(() => {
    const angle = new URLSearchParams(location.search).get('student')
    return angle === 'side' ? 'studentSide' : angle === 'back' ? 'studentBack' : 'doorway'
  })
  const [reset,setReset] = useState(0)
  const [entering,setEntering] = useState(false)
  const [chatting,setChatting]=useState(false)
  function inspect(next:ViewName) {
    if(next!=='seated')setChatting(false)
    setEntering(false)
    setView(next)
    setReset(n=>n+1)
  }
  function enter() {
    if(view==='doorway') setEntering(true)
    else inspect('seated')
  }
  return <main>
    <section className="scene" aria-label="教室建筑实时三维预览">
      <Classroom view={view} reset={reset} entering={entering} onEnter={enter} onArrival={()=>inspect('seated')}
        chatting={chatting} onChatReady={()=>setChatting(true)}/>
    </section>
    <header><span>刘看山的平行世界</span><h1>高中教室</h1></header>
    <footer>
      <div className="caption" aria-live="polite"><strong>{entering?'正在入座':{doorway:'后门远景',seated:'我的座位',interior:'室内检查',seating:'前后桌位置',corridor:'右侧走廊',hallway:'走廊内',studentSide:'第一排 · 侧前方',studentBack:'第一排 · 后侧'}[view]}</strong>
        <span>{chatting?'正在和前桌说悄悄话':entering?'沿过道走向第五排':view==='doorway'?'点击戴红围巾的刘看山或他的课桌入座':view==='seated'?'点前桌的肩膀拍一拍 · 拖动环顾':'拖动画面环顾教室'}</span>
      </div>
      <nav aria-label="检查视点">
        <button aria-pressed={!entering && view==='doorway'} onClick={()=>inspect('doorway')}>后门观察</button>
        <button aria-pressed={view==='interior'} onClick={()=>inspect('interior')}>室内检查</button>
        <button aria-pressed={view==='seating'} onClick={()=>inspect('seating')}>查看前后桌</button>
        <button disabled={entering} onClick={enter}>{view==='seated'?'视角回正':'我的座位'}</button>
        <button aria-pressed={view==='corridor'||view==='hallway'} onClick={()=>inspect(view==='corridor'?'hallway':'corridor')}>{view==='corridor'?'站到走廊':'看走廊侧'}</button>
        <button aria-pressed={view==='studentSide'||view==='studentBack'} onClick={()=>inspect(view==='studentSide'?'studentBack':'studentSide')}>{view==='studentSide'?'看同学背面':'看前排同学'}</button>
      </nav>
    </footer>
    {chatting&&view==='seated'&&<ClassroomChat client={campusChat} onEnd={()=>setChatting(false)}/>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
