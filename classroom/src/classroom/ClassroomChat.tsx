import { useEffect, useRef, useState, type FormEvent } from 'react'
import { localReply, type Message, type ReplyProvider } from './classroomDialogue'

const games = [
  {id: 'rps', text: '要不要来把剪刀石头布？'},
  {id: 'gomoku', text: '咱俩下一盘五子棋？'},
  {id: 'draw', text: '你画，我猜，怎么样？'},
] as const
type GameActions = Record<typeof games[number]['id'], () => void>

export function ClassroomChat({onEnd,reply=localReply,opening='嗯？我听着呢。你想说什么？',context='教室',onGame}:{onEnd:()=>void,onGame?:GameActions,reply?:ReplyProvider,opening?:string,context?:'教室'|'办公室'}){
  const [history,setHistory]=useState<Message[]>([{role:'companion',text:opening}])
  const [draft,setDraft]=useState('')
  const [officeInvite,setOfficeInvite]=useState(false)
  function say(text:string,answer?:string){
    setError('')
    setHistory(current=>{
      const next:Message[]=[...current,{role:'user',text}]
      if(answer)next.push({role:'companion',text:answer})
      return next
    })
  }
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
    {onGame&&<div className="chat-suggestions" aria-label="可以这样问">
      {officeInvite ? <>
        <button disabled={busy} onClick={()=>location.assign('?scene=office&chat=1')}>想啊，带我去看看。</button>
        <button disabled={busy} onClick={()=>{
          say('等会儿再去。','好啊，我还在这儿呢。')
          setOfficeInvite(false)
        }}>等会儿再去。</button>
      </> : <>
        {games.map(({id,text})=><button key={id} data-game={id} disabled={busy} onClick={()=>{
          say(text)
          onGame[id]()
        }}>{text}</button>)}
        <button disabled={busy} onClick={()=>{
          say('十年后的你在做什么？','你想和十年后的我聊天吗？')
          setOfficeInvite(true)
        }}>十年后的你在做什么？</button>
      </>}
    </div>}
    <form onSubmit={submit}><input ref={field} autoFocus aria-label="悄悄话" placeholder={context==='办公室'?'跟刘看山说句话……':'跟前桌说句话……'}
      value={draft} readOnly={busy} onChange={e=>setDraft(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault()}}/>
      <button disabled={busy||!draft.trim()} type="submit">发送</button></form>
  </section>
}
