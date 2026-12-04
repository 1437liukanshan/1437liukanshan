import { useEffect, useRef, useState, type FormEvent } from 'react'
import { localReply, type Message, type ReplyProvider } from './classroomDialogue'

export function ClassroomChat({onEnd,reply=localReply,opening='嗯？我听着呢。你想说什么？',context='教室'}:{onEnd:()=>void,reply?:ReplyProvider,opening?:string,context?:'教室'|'办公室'}){
  const [history,setHistory]=useState<Message[]>([{role:'companion',text:opening}])
  const [draft,setDraft]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const request=useRef<AbortController|null>(null)
  const log=useRef<HTMLDivElement>(null)
  const field=useRef<HTMLInputElement>(null)
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[history,busy,error])
  async function submit(e:FormEvent){
    e.preventDefault()
    const text=draft.trim()
    if(!text || request.current)return
    const controller=new AbortController()
    request.current=controller
    const next:Message[]=[...history,{role:'user',text}]
    setHistory(next);setDraft('');setBusy(true);setError('')
    try{
      const answer=await reply(next,controller.signal)
      if(!controller.signal.aborted)setHistory([...next,{role:'companion',text:answer}])
    }catch{
      if(!controller.signal.aborted){
        setHistory(history);setDraft(text);setError('这句没送到，再发一次吧。')
      }
    }finally{
      if(!controller.signal.aborted){request.current=null;setBusy(false);field.current?.focus()}
    }
  }
  return <section className="chat-panel" aria-label="和刘看山聊天">
    <div className="chat-heading"><h2>刘看山</h2><small>本地模拟对话</small>
      <button onClick={onEnd}>结束聊天</button></div>
    <div className="chat-log" role="log" aria-label={context==='办公室'?'工位对话':'课堂悄悄话'} ref={log}>
      {history.map((m,i)=><p className={'chat-line '+m.role} key={i}>
        <span className="speaker">{m.role==='user'?'我':'刘看山'}</span>{m.text}
      </p>)}
      {(busy||error)&&<p role="status">{error||'刘看山想了想……'}</p>}
    </div>
    <form onSubmit={submit}><input ref={field} autoFocus aria-label="悄悄话" placeholder={context==='办公室'?'跟刘看山说句话……':'跟前桌说句话……'}
      value={draft} readOnly={busy} onChange={e=>setDraft(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault()}}/>
      <button disabled={busy||!draft.trim()} type="submit">发送</button></form>
  </section>
}
