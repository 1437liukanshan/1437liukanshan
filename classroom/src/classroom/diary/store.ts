// Private diary model and persistence. Text never leaves this module or reaches logs.
export type DiaryMode='normal'|'invisible'
export type DiaryPhase='closed'|'opening'|'writing'|'closing'
export type HideDelay=0|1|3|5|10
export type DiaryPage={id:string;created:number;modified:number;text:string;stamps:number[]}
export type DiaryState={version:1;pages:DiaryPage[];current:number;mode:DiaryMode;delay:HideDelay;aiRead:boolean}

export const PAGE_CHARS=330
export const DIARY_KEY='classroom.diary.v1'
const AI_KEY='classroom.diary.aiRead'

function uid(){return 'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}

export function blankPage(now=Date.now()):DiaryPage{
  return {id:uid(),created:now,modified:now,text:'',stamps:[]}
}
export function freshDiary():DiaryState{
  // A brand-new diary starts in invisible mode; the switch at the page top still toggles it.
  return {version:1,pages:[blankPage()],current:0,mode:'invisible',delay:3,aiRead:false}
}

function validPage(p:unknown):p is DiaryPage{
  if(!p || typeof p!=='object')return false
  const q=p as DiaryPage
  return typeof q.id==='string' && typeof q.created==='number' && typeof q.modified==='number'
    && typeof q.text==='string' && Array.isArray(q.stamps) && q.stamps.length===q.text.length
}
export function loadDiary():DiaryState{
  try{
    const raw=localStorage.getItem(DIARY_KEY)
    if(!raw)return freshDiary()
    const data=JSON.parse(raw) as Partial<DiaryState>
    const pages=Array.isArray(data.pages)?data.pages.filter(validPage):[]
    if(!pages.length)return freshDiary()
    const delay=[0,1,3,5,10].includes(Number(data.delay))?Number(data.delay) as HideDelay:3
    const mode=data.mode==='invisible'?'invisible':'normal'
    const aiRead=data.aiRead===true
    const current=Math.min(Math.max(0,Number(data.current)||0),pages.length-1)
    return {version:1,pages,current,mode,delay,aiRead}
  }catch{return freshDiary()}
}
export function saveDiary(state:DiaryState){
  try{
    localStorage.setItem(DIARY_KEY,JSON.stringify(state))
    localStorage.setItem(AI_KEY,String(state.aiRead))
  }catch{/* storage may be full or blocked; keep the session copy */}
}

// Rewrite the current page's text and keep a per-character timestamp for the fade effect.
export function setText(page:DiaryPage,next:string,now=Date.now()):DiaryPage{
  let text=next.slice(0,PAGE_CHARS)
  if(text===page.text)return page
  const old=page.text, stamps=page.stamps.slice()
  let prefix=0
  while(prefix<old.length && prefix<text.length && old[prefix]===text[prefix])prefix++
  let suffix=0
  while(suffix<old.length-prefix && suffix<text.length-prefix && old[old.length-1-suffix]===text[text.length-1-suffix])suffix++
  const removed=old.length-prefix-suffix
  const added=text.length-prefix-suffix
  stamps.splice(prefix,removed,...Array.from({length:added},()=>now))
  return {...page,text,stamps,modified:now}
}

// Authorised reader: only the current page, only when the user turned the switch on.
export function readDiaryForAi(state:DiaryState):string|null{
  if(!state.aiRead)return null
  const page=state.pages[state.current]
  return page?page.text:null
}
