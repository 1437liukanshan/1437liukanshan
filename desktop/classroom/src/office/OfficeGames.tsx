import {useEffect,useMemo,useRef,useState} from 'react'

/** 两款办公室摸鱼小游戏：老板来了（打地鼠）、收拾工位（分类收纳）。 */

function GameFrame({title,hint,onClose,children}:{title:string;hint:string;onClose:()=>void;children:React.ReactNode}){
  return <section className="office-game" role="dialog" aria-label={title}>
    <div className="office-game-head"><strong>{title}</strong><span>{hint}</span>
      <button className="office-game-close" onClick={onClose} aria-label="关闭">×</button></div>
    <div className="office-game-body">{children}</div>
  </section>
}

const WHACK_ITEMS=['刷手机','看视频','泡咖啡','吃零食','逛淘宝','回私聊','看球赛','打游戏','摸鱼','翻毕业照']
const PHOTO_ITEM=WHACK_ITEMS.indexOf('翻毕业照')
const PHOTO_LINES=['别看了，那年夏天。','照片里我还戴着红领巾。','这张是高三毕业那天拍的。']
const KEEPSAKE_LINES:Record<number,string>={
  17:'那张纸条你还留着啊……我以为早扔了。',
  18:'毕业照我也有同一张，背面写着「别忘了我」。',
}

export function OfficeWhack({onClose}:{onClose:()=>void}){
  const [holes,setHoles]=useState<({item:number;until:number}|null)[]>(()=>Array(9).fill(null))
  const [score,setScore]=useState(0)
  const [lives,setLives]=useState(3)
  const [time,setTime]=useState(60)
  const [combo,setCombo]=useState(0)
  const [boss,setBoss]=useState(0)
  const [line,setLine]=useState('')
  const [phase,setPhase]=useState<'ready'|'play'|'over'>('ready')
  const spawnAt=useRef(0)
  const bossAt=useRef(12000)
  const startedAt=useRef(0)

  const best=Number(localStorage.getItem('office.whack.best')||0)

  useEffect(()=>{
    if(phase!=='play')return
    const id=window.setInterval(()=>{
      const now=Date.now()
      const elapsed=now-startedAt.current
      const left=Math.max(0,60-elapsed/1000)
      setTime(left)
      if(left<=0){setPhase('over');return}

      // 老板路过：每 12 秒一次，持续 2 秒
      if(elapsed>bossAt.current){setBoss(now+2000);bossAt.current+=12000}
      setBoss(prev=>prev&&now>prev?0:prev)

      setHoles(prev=>{
        const next=prev.map(h=>h&&now>h.until?null:h)
        const gap=Math.max(420,900-elapsed*0.008)
        if(now-spawnAt.current>gap){
          spawnAt.current=now
          const empty=next.map((h,i)=>h===null?i:-1).filter(i=>i>=0)
          if(empty.length){
            const idx=empty[Math.floor(Math.random()*empty.length)]
            next[idx]={item:Math.floor(Math.random()*WHACK_ITEMS.length),until:now+1400}
          }
        }
        return next
      })
    },200)
    return ()=>window.clearInterval(id)
  },[phase])

  // 老板走时还没收起的，每个扣一条命
  useEffect(()=>{
    if(phase!=='play'||!boss)return
    const id=window.setTimeout(()=>{
      setHoles(prev=>{
        const open=prev.filter(Boolean).length
        if(open)setLives(v=>Math.max(0,v-open))
        return prev.map(()=>null)
      })
      setBoss(0)
    },2000)
    return ()=>window.clearTimeout(id)
  },[boss,phase])

  useEffect(()=>{if(lives<=0)setPhase('over')},[lives])

  useEffect(()=>{
    if(phase!=='over')return
    if(score>best)localStorage.setItem('office.whack.best',String(score))
  },[phase,score,best])

  function start(){
    setScore(0);setLives(3);setTime(60);setCombo(0);setBoss(0)
    setHoles(Array(9).fill(null));spawnAt.current=0;bossAt.current=12000;startedAt.current=Date.now()
    setPhase('play')
  }
  function hit(i:number){
    if(phase!=='play')return
    setHoles(prev=>{
      if(!prev[i])return prev
      const next=prev.slice();next[i]=null
      if(prev[i]!.item===PHOTO_ITEM){
        setLine(PHOTO_LINES[Math.floor(Math.random()*PHOTO_LINES.length)])
        setScore(s=>s+5)
      }else{
        setScore(s=>s+10+Math.min(25,combo*5))
        setCombo(c=>c+1)
      }
      return next
    })
  }
  function emptyHit(){
    if(phase!=='play')return
    setCombo(0)
    setScore(s=>Math.max(0,s-1))
  }

  return <GameFrame title="老板来了 · 摸鱼打地鼠" hint="点掉摸鱼行为；老板路过前全部收起" onClose={onClose}>
    <div className="office-hud">
      <span>得分 <b>{score}</b></span><span>连击 <b>{combo}</b></span>
      <span>剩余 <b>{Math.ceil(time)}s</b></span><span>命 <b>{'♥'.repeat(lives)||'—'}</b></span>
      <span>最高 <b>{Math.max(best,score)}</b></span>
    </div>
    {line&&<p className="office-line">{line}</p>}
    {boss>0&&<div className="office-boss">老板路过！快收起来</div>}
    <div className="office-grid">
      {holes.map((h,i)=><button key={i} className={'office-hole'+(h?' up':'')} onClick={()=>h?hit(i):emptyHit()}>
        {h?WHACK_ITEMS[h.item]:''}
      </button>)}
    </div>
    {phase!=='play'&&<div className="office-game-veil">
      {phase==='ready'?<>
        <p>60 秒内尽量点掉冒头的摸鱼行为；老板每 12 秒路过一次，没来得及收的每条命。</p>
        <button onClick={start}>开始摸鱼</button>
      </>:<>
        <p>结束：{score} 分（最高 {Math.max(best,score)}）</p>
        <button onClick={start}>再来一局</button>
      </>}
    </div>}
  </GameFrame>
}

type TidyCat='file'|'misc'|'trash'
const TIDY_ITEMS:{id:number;label:string;cat:TidyCat}[]=[
  {id:1,label:'周报草稿',cat:'file'},{id:2,label:'排期表',cat:'file'},{id:3,label:'需求文档',cat:'file'},
  {id:4,label:'会议纪要',cat:'file'},{id:5,label:'合同扫描件',cat:'file'},{id:6,label:'报销单',cat:'file'},
  {id:7,label:'充电线',cat:'misc'},{id:8,label:'绿植',cat:'misc'},{id:9,label:'马克杯',cat:'misc'},
  {id:10,label:'耳机',cat:'misc'},{id:11,label:'护手霜',cat:'misc'},{id:12,label:'抱枕',cat:'misc'},
  {id:13,label:'零食袋',cat:'trash'},{id:14,label:'快递盒',cat:'trash'},{id:15,label:'空水瓶',cat:'trash'},
  {id:16,label:'用过的便签',cat:'trash'},
  {id:17,label:'高中的纸条',cat:'misc'},{id:18,label:'毕业照',cat:'misc'},
]
const BINS:{cat:TidyCat;label:string;hint:string}[]=[
  {cat:'file',label:'抽屉',hint:'文件类'},{cat:'misc',label:'柜子',hint:'杂物'},{cat:'trash',label:'垃圾桶',hint:'垃圾'},
]

export function OfficeTidy({onClose}:{onClose:()=>void}){
  const [sorted,setSorted]=useState<number[]>([])
  const [selected,setSelected]=useState<number|null>(null)
  const [score,setScore]=useState(0)
  const [wrong,setWrong]=useState(0)
  const [time,setTime]=useState(90)
  const [phase,setPhase]=useState<'ready'|'play'|'over'>('ready')
  const [line,setLine]=useState('')

  useEffect(()=>{
    if(phase!=='play')return
    const id=window.setInterval(()=>setTime(t=>{
      const n=Math.max(0,t-0.5)
      if(n<=0)setPhase('over')
      return n
    }),500)
    return ()=>window.clearInterval(id)
  },[phase])

  const remaining=useMemo(()=>TIDY_ITEMS.filter(i=>!sorted.includes(i.id)),[sorted])

  function start(){setSorted([]);setSelected(null);setScore(0);setWrong(0);setTime(90);setPhase('play')}
  function drop(cat:TidyCat){
    if(phase!=='play'||selected===null)return
    const item=TIDY_ITEMS.find(i=>i.id===selected)
    if(!item)return
    if(item.cat===cat){
      setSorted(s=>[...s,item.id]);setScore(v=>v+10);setSelected(null)
      if(KEEPSAKE_LINES[item.id])setLine(KEEPSAKE_LINES[item.id])
    }
    else{setWrong(v=>v+1);setTime(t=>Math.max(0,t-3));setSelected(null)}
  }
  useEffect(()=>{if(phase==='play'&&remaining.length===0)setPhase('over')},[remaining.length,phase])

  return <GameFrame title="收拾工位" hint="选中物品，再点对应的收纳位置" onClose={onClose}>
    <div className="office-hud">
      <span>得分 <b>{score}</b></span><span>剩余 <b>{Math.ceil(time)}s</b></span>
      <span>放错 <b>{wrong}</b></span><span>还剩 <b>{remaining.length}</b> 件</span>
    </div>
    {line&&<p className="office-line">{line}</p>}
    <div className="office-tidy">
      <div className="office-items">
        {remaining.map(i=><button key={i.id} className={'office-item'+(selected===i.id?' selected':'')}
          onClick={()=>setSelected(i.id)}>{i.label}</button>)}
        {!remaining.length&&<p className="office-clear">工位干净了。</p>}
      </div>
      <div className="office-bins">
        {BINS.map(b=><button key={b.cat} className="office-bin" onClick={()=>drop(b.cat)}>
          <strong>{b.label}</strong><span>{b.hint}</span></button>)}
      </div>
    </div>
    {phase!=='play'&&<div className="office-game-veil">
      {phase==='ready'?<>
        <p>90 秒内把 16 件东西放进抽屉、柜子或垃圾桶。放错扣 3 秒。</p>
        <button onClick={start}>开始收拾</button>
      </>:<>
        <p>{remaining.length?`时间到，还剩 ${remaining.length} 件`:`收拾完了`}：{score} 分，放错 {wrong} 次</p>
        <button onClick={start}>再来一局</button>
      </>}
    </div>}
  </GameFrame>
}
