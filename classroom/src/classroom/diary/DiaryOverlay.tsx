import { useEffect, useMemo, useRef, useState } from 'react'
import { quadMatrix } from './projection'
import { blankPage, loadDiary, PAGE_CHARS, saveDiary, setText, type DiaryState, type HideDelay } from './store'
import './Diary.css'

const SHEET_W=560,SHEET_H=720
const DELAYS:[HideDelay,string][]=[[0,'立即'],[1,'1 秒'],[3,'3 秒'],[5,'5 秒'],[10,'10 秒']]
const pad=(n:number)=>String(n).padStart(2,'0')
function fmt(ts:number){const d=new Date(ts);return `${d.getFullYear()} 年 ${pad(d.getMonth()+1)} 月 ${pad(d.getDate())} 日`}

function Eye({open}:{open:boolean}){
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
    <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z"/>
    {open?<circle cx="12" cy="12" r="2.8"/>:<path d="M4 4l16 16"/>}
  </svg>
}

export function DiaryOverlay({quad,onExit}:{quad:number[]|null,onExit:()=>void}){
  const [state,setState]=useState<DiaryState>(()=>loadDiary())
  const [reveal,setReveal]=useState(false)
  const [now,setNow]=useState(()=>Date.now())
  const ta=useRef<HTMLTextAreaElement>(null)
  const page=state.pages[state.current]

  useEffect(()=>{const id=window.setTimeout(()=>saveDiary(state),320);return ()=>window.clearTimeout(id)},[state])
  const latest=useRef(state)
  useEffect(()=>{latest.current=state},[state])
  useEffect(()=>()=>{saveDiary(latest.current)},[])
  useEffect(()=>{
    const h=()=>saveDiary(state)
    window.addEventListener('beforeunload',h)
    return ()=>window.removeEventListener('beforeunload',h)
  },[state])
  useEffect(()=>{ta.current?.focus()},[])
  useEffect(()=>{
    if(state.mode!=='invisible'||reveal)return
    const id=window.setInterval(()=>setNow(Date.now()),120)
    return ()=>window.clearInterval(id)
  },[state.mode,reveal,page.text.length])
  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onExit()}}
    window.addEventListener('keydown',h)
    return ()=>window.removeEventListener('keydown',h)
  },[onExit])

  const hidden=useMemo(()=>{
    if(state.mode!=='invisible')return 0
    const delay=state.delay*1000
    return page.stamps.filter(st=>now-st>delay).length
  },[page.stamps,state.mode,state.delay,now])
  const invisible=state.mode==='invisible'&&!reveal
  const full=page.text.length>=PAGE_CHARS

  function update(text:string){
    setState(s=>({...s,pages:s.pages.map((p,i)=>i===s.current?setText(p,text):p)}))
  }
  function goPage(delta:number){
    setState(s=>{const next=Math.min(s.pages.length-1,Math.max(0,s.current+delta));return next===s.current?s:{...s,current:next}})
    setReveal(false)
  }
  function newPage(){
    setState(s=>{const pages=[...s.pages,blankPage()];return {...s,pages,current:pages.length-1}})
    setReveal(false)
  }
  function deletePage(){
    if(!window.confirm('删除这一页？删除后无法恢复。'))return
    setState(s=>{
      if(s.pages.length<=1)return {...s,pages:[blankPage()],current:0}
      const pages=s.pages.filter((_,i)=>i!==s.current)
      return {...s,pages,current:Math.min(s.current,pages.length-1)}
    })
    setReveal(false)
  }
  // Enter on a full page saves it and moves on to the next blank page.
  function advanceOnFull(){
    setState(s=>{
      const p=s.pages[s.current]
      if(p.text.length<PAGE_CHARS)return s
      if(s.current<s.pages.length-1)return {...s,current:s.current+1}
      const pages=[...s.pages,blankPage()]
      return {...s,pages,current:pages.length-1}
    })
    setReveal(false)
  }
  function toggleMode(){
    if(state.mode==='invisible'){
      const delay=state.delay*1000
      const hasHidden=page.stamps.some(st=>Date.now()-st>delay)
      if(hasHidden&&!window.confirm('切换到普通模式并显示已隐形的内容？'))return
      setState(s=>({...s,mode:'normal'}))
    }else{
      // Start the fade clock from now so existing text visibly fades after the delay.
      const start=Date.now()
      setState(s=>({...s,mode:'invisible',pages:s.pages.map((p,i)=>i===s.current
        ?{...p,stamps:p.text.split('').map(()=>start)}:p)}))
    }
    setReveal(false)
  }
  function opacity(i:number){
    if(!invisible)return 1
    const stamp=page.stamps[i]??0
    const age=now-stamp, delay=state.delay*1000
    if(age<=delay)return 1
    return Math.max(0,1-(age-delay)/700)
  }

  const style=quad?{width:SHEET_W,height:SHEET_H,transform:quadMatrix(SHEET_W,SHEET_H,quad),pointerEvents:'auto' as const}
    :{width:SHEET_W,height:SHEET_H,opacity:0,pointerEvents:'none' as const}
  return <div className="diary-layer">
    <div className="diary-sheet" style={style}>
      <div className="diary-head">
        <span>{fmt(page.created)}</span>
        <span>第 {state.current+1} / {state.pages.length} 页</span>
      </div>
      <div className="diary-write">
        <textarea ref={ta} className="diary-input" spellCheck={false} maxLength={PAGE_CHARS}
          style={invisible?{color:'transparent',WebkitTextFillColor:'transparent'}:undefined}
          value={page.text} onChange={e=>update(e.target.value)}
          onKeyDown={e=>{
            const composing=e.nativeEvent.isComposing||e.keyCode===229
            if(composing)return
            if(e.key==='Enter'&&!e.shiftKey&&full){e.preventDefault();advanceOnFull()}
          }}/>
        {invisible&&<div className="diary-fade" aria-hidden>
          {page.text.split('').map((ch,i)=>ch==='\n'?'\n':<span key={i} style={{opacity:opacity(i)}}>{ch}</span>)}
        </div>}
      </div>
      <div className="diary-mode">
        <button className={state.mode==='invisible'?'on':''} onClick={toggleMode} title="切换普通 / 隐形日记">
          <Eye open={state.mode==='normal'}/>
          <span>{state.mode==='invisible'?'隐形':'普通'}</span>
        </button>
        {state.mode==='invisible'&&<label className="diary-delay">隐藏
          <select value={state.delay} onChange={e=>{setState(s=>({...s,delay:Number(e.target.value) as HideDelay}))}}>
            {DELAYS.map(([v,l])=><option key={v} value={v}>{l}</option>)}
          </select></label>}
      </div>
      <div className="diary-foot">
        <button className="diary-icon" onClick={onExit} title="退出（Esc）">×</button>
        {invisible&&hidden>0&&<button className="diary-text" onClick={()=>setReveal(true)}>临时查看</button>}
        {reveal&&<button className="diary-text" onClick={()=>setReveal(false)}>重新隐藏</button>}
      </div>
      <div className="diary-side">
        <button className="diary-icon" onClick={()=>goPage(-1)} disabled={state.current===0} title="上一页">‹</button>
        <span className="diary-count">{state.current+1}</span>
        <button className="diary-icon" onClick={()=>goPage(1)} disabled={state.current>=state.pages.length-1} title="下一页">›</button>
      </div>
      <div className="diary-tools">
        <label className="diary-ai" title="开启后刘看山才可读取当前页">
          <input type="checkbox" checked={state.aiRead} onChange={e=>{const on=e.target.checked;setState(s=>({...s,aiRead:on}))}}/>
          允许刘看山读
        </label>
        <button className="diary-text" onClick={newPage}>新页</button>
        <button className="diary-text" onClick={deletePage}>删页</button>
      </div>
      {full&&<div className="diary-full">本页已写满 · 按 Enter 翻到下一页</div>}
    </div>
  </div>
}
