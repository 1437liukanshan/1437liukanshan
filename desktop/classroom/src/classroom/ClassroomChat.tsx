import { travel } from './SceneTravel'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { localReply, type Message, type ReplyProvider } from './classroomDialogue'
import { checkChatService, createServiceReply, loadServiceHistory, type ChatScene } from './chatService'

const games = [
  {id: 'rps', text: '要不要来把剪刀石头布？'},
  {id: 'gomoku', text: '咱俩下一盘五子棋？'},
  {id: 'draw', text: '你画，我猜，怎么样？'},
] as const
type GameActions = Record<typeof games[number]['id'], () => void>
type LinkState = 'checking' | 'service' | 'local' | 'offline'

const linkLabel: Record<LinkState, string> = {
  checking: '正在连接聊天服务…',
  service: '本地聊天服务',
  local: '本地模拟对话（服务未启动）',
  offline: '聊天连接暂不可用',
}

export function ClassroomChat({onEnd,reply=localReply,opening='嗯？我听着呢。你想说什么？',context='教室',onGame,apiScene}:{onEnd:()=>void,onGame?:GameActions,reply?:ReplyProvider,opening?:string,context?:'教室'|'办公室',apiScene?:ChatScene}){
  const [history,setHistory]=useState<Message[]>([{role:'companion',text:opening}])
  const [draft,setDraft]=useState('')
  const [officeInvite,setOfficeInvite]=useState(false)
  const [link,setLink]=useState<LinkState>(apiScene?'checking':'local')
  const [provider,setProvider]=useState('')
  const serviceReply=useRef<ReplyProvider|null>(null)
  if(apiScene&&!serviceReply.current)serviceReply.current=createServiceReply(apiScene)

  function say(text:string,answer?:string){
    lastUserAt.current=Date.now();nudgeCount.current=0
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
  // 用户 60 秒不说话，刘看山主动找话（最多 3 次，按场景换口吻）
  const lastUserAt=useRef(Date.now())
  const nudgeCount=useRef(0)
  useEffect(()=>{
    const lines=context==='办公室'
      ? ['忙完了吗？','茶水间还有乌龙，去不去？','老板刚走过去，吓我一跳。']
      : ['你还在吗？','刚窗外有只鸟一直在叫。','要不……放学去小卖部？']
    const id=window.setInterval(()=>{
      if(request.current||busy)return
      if(Date.now()-lastUserAt.current<60000)return
      if(nudgeCount.current>=lines.length)return
      const line=lines[nudgeCount.current]
      nudgeCount.current+=1
      lastUserAt.current=Date.now()
      setHistory(current=>[...current,{role:'companion',text:line}])
    },4000)
    return ()=>window.clearInterval(id)
  },[busy,context])
  const log=useRef<HTMLDivElement>(null)
  const field=useRef<HTMLInputElement>(null)
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[history,busy,error])
  useEffect(()=>{
    if(!apiScene)return
    const controller=new AbortController()
    setBusy(true)
    checkChatService(controller.signal).then(async result=>{
      if(controller.signal.aborted)return
      setLink(result.ok?'service':'offline')
      setProvider(result.provider)
      if(result.ok) {
        try {
          const restored=await loadServiceHistory(apiScene,controller.signal)
          if(!controller.signal.aborted && restored.length)setHistory(restored)
        } catch {
          if(!controller.signal.aborted)setError('历史暂时没加载出来，可以稍后重新打开聊天。')
        }
      }
      if(!controller.signal.aborted)setBusy(false)
    })
    return()=>controller.abort()
  },[apiScene])
  async function submit(e:FormEvent){
    e.preventDefault()
    const text=draft.trim()
    if(!text || request.current || busy)return
    lastUserAt.current=Date.now();nudgeCount.current=0
    const controller=new AbortController()
    request.current=controller
    const next:Message[]=[...history,{role:'user',text}]
    setHistory(next);setDraft('');setBusy(true);setError('')
    const talk:ReplyProvider=apiScene&&serviceReply.current?serviceReply.current:reply
    try{
      const answer=await talk(next,controller.signal)
      if(!controller.signal.aborted)setHistory([...next,{role:'companion',text:answer}])
    }catch(reason){
      if(!controller.signal.aborted){
        setHistory(history);setDraft(text)
        setError(reason instanceof Error ? reason.message : '这句没送到，再发一次吧。')
      }
    }finally{
      if(!controller.signal.aborted){request.current=null;setBusy(false);field.current?.focus()}
    }
  }
  const linkText=link==='service'&&provider?(provider==='mock'?'模拟回复':provider==='deepseek'?'DeepSeek · 真实模型':'聊天 API 尚未配置'):linkLabel[link]
  return <section className="chat-panel" aria-label="和刘看山聊天">
    <div className="chat-heading"><h2>刘看山</h2><small data-link={link}>{linkText}</small>
      <button onClick={onEnd}>结束聊天</button></div>
    <div className="chat-log" role="log" aria-label={context==='办公室'?'工位对话':'课堂悄悄话'} ref={log}>
      {history.map((m,i)=><p className={'chat-line '+m.role} key={i}>
        <span className="speaker">{m.role==='user'?'我':'刘看山'}</span>{m.text}
      </p>)}
      {(busy||error)&&<p role="status">{error||'刘看山想了想……'}</p>}
    </div>
    {onGame&&<div className="chat-suggestions" aria-label="可以这样问">
      {officeInvite ? <>
        <button disabled={busy} onClick={()=>travel('office',{chat:true})}>想啊，带我去看看。</button>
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
