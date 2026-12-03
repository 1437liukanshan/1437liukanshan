import { useEffect, useRef, useState, type FormEvent } from 'react'
import { localReply, type Message, type ReplyProvider } from './classroomDialogue'
import { ChatError, type CampusChatClient } from './campusChatClient'

const greeting: Message = {role:'companion',text:'嗯？我听着呢。你想说什么？'}

export function ClassroomChat({onEnd,reply=localReply,client}:{
  onEnd:()=>void,reply?:ReplyProvider,client?:CampusChatClient
}){
  const [history,setHistory]=useState<Message[]>(client?[]:[greeting])
  const [draft,setDraft]=useState('')
  const [busy,setBusy]=useState(false)
  const [ready,setReady]=useState(!client)
  const [provider,setProvider]=useState(client?'connecting':'local')
  const [error,setError]=useState('')
  const [reload,setReload]=useState(0)
  const request=useRef<AbortController|null>(null)
  const refreshing=useRef(false)
  const log=useRef<HTMLDivElement>(null)
  const field=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(!client)return
    const controller=new AbortController()
    async function refresh(initial=false){
      if(refreshing.current||request.current)return
      refreshing.current=true
      // Expired turns must disappear even when the service is unreachable.
      setHistory(items=>items.filter(m=>!m.expiresAt||Date.parse(m.expiresAt)>Date.now()))
      try{
        const data=await client!.load(controller.signal)
        if(controller.signal.aborted)return
        setHistory(data.messages.length?data.messages:[greeting])
        setProvider(data.provider);setReady(true)
        if(initial)setError('')
      }catch(error){
        if(controller.signal.aborted)return
        setError(error instanceof Error?error.message:'聊天服务暂时不可用。')
        if(initial)setReady(false)
      }finally{refreshing.current=false}
    }
    setReady(false);setError('');void refresh(true)
    const timer=setInterval(()=>{if(document.visibilityState==='visible')void refresh()},15000)
    const onVisible=()=>{if(document.visibilityState==='visible')void refresh()}
    document.addEventListener('visibilitychange',onVisible)
    return ()=>{
      controller.abort();clearInterval(timer)
      document.removeEventListener('visibilitychange',onVisible)
    }
  },[client,reload])
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[history,busy,error])
  async function submit(e:FormEvent){
    e.preventDefault()
    const text=draft.trim()
    if(!text||!ready||request.current||refreshing.current)return
    const controller=new AbortController()
    request.current=controller
    const next:Message[]=[...history,{role:'user',text}]
    setHistory(next);setDraft('');setBusy(true);setError('')
    try{
      if(client){
        const answer=await client.send(text,controller.signal)
        if(!controller.signal.aborted){
          const previous=history.filter(m=>m.requestId!==answer.requestId&&(!m.expiresAt||Date.parse(m.expiresAt)>Date.now()))
          setHistory([...previous,{role:'user',text,expiresAt:answer.expiresAt,requestId:answer.requestId},
            {role:'companion',text:answer.reply,expiresAt:answer.expiresAt,requestId:answer.requestId}])
          setProvider(answer.provider)
        }
      }else{
        const answer=await reply(next,controller.signal)
        if(!controller.signal.aborted)setHistory([...next,{role:'companion',text:answer}])
      }
    }catch(error){
      if(!controller.signal.aborted){
        setHistory(history);setDraft(text)
        setError(error instanceof Error?error.message:'回复暂时未确认，请重试。')
        if(error instanceof ChatError&&['SESSION_INVALID','SESSION_EXPIRED'].includes(error.code))setReady(false)
      }
    }finally{
      if(!controller.signal.aborted){request.current=null;setBusy(false);field.current?.focus()}
    }
  }
  const mode=provider==='deepseek'?'DeepSeek · 校园':provider==='mock'?'模拟模式 · 固定回复'
    :provider==='local'?'本地模拟对话':'正在连接'
  return <section className="chat-panel" aria-label="和刘看山聊天">
    <div className="chat-heading"><h2>刘看山</h2><small>{mode}</small>
      <button onClick={onEnd}>结束聊天</button></div>
    {client&&<p className="chat-retention">{client.persistent?'校园记录保存 24 小时':'浏览器存储不可用，刷新后无法恢复此会话'}</p>}
    <div className="chat-log" role="log" aria-label="课堂悄悄话" ref={log}>
      {history.map((m,i)=><p className={'chat-line '+m.role} key={i}>
        <span className="speaker">{m.role==='user'?'我':'刘看山'}</span>{m.text}
      </p>)}
      {(busy||error||!ready)&&<p role="status">{error||(busy?'刘看山想了想……':'正在恢复校园聊天……')}</p>}
    </div>
    {client&&!ready&&error&&<button className="chat-reconnect" onClick={()=>setReload(n=>n+1)}>重新连接</button>}
    <form onSubmit={submit}><input ref={field} autoFocus aria-label="悄悄话" placeholder="跟前桌说句话……"
      value={draft} maxLength={1000} disabled={!ready} readOnly={busy} onChange={e=>setDraft(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault()}}/>
      <button disabled={!ready||busy||!draft.trim()} type="submit">发送</button></form>
  </section>
}
