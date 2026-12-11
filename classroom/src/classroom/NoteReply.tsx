import { useLayoutEffect, useRef, useState } from 'react'

export const noteQuestion='下课去晒太阳？'

// Draw on the inner surface of the folding leaf. Opening around X reverses the vertical texture coordinate.
export function drawReply(ctx:CanvasRenderingContext2D, text:string){
  ctx.save()
  ctx.translate(0,342)
  ctx.scale(1,-1)
  ctx.fillStyle='#f7f3de'
  ctx.fillRect(0,0,512,342)
  ctx.strokeStyle='#becac2'
  for(let y=55;y<330;y+=45){
    ctx.beginPath()
    ctx.moveTo(22,y)
    ctx.lineTo(488,y+1)
    ctx.stroke()
  }
  const content=text || '点这里写回复'
  let lines:string[]=[]
  let size=text?52:35
  for(;size>=20;size-=2){
    ctx.font=size+'px KaiTi, STKaiti, serif'
    lines=[]
    for(const paragraph of content.split('\n')){
      let line=''
      for(const char of paragraph){
        if(line && ctx.measureText(line+char).width>448){lines.push(line);line=''}
        line+=char
      }
      lines.push(line)
    }
    if(lines.length*size*1.26<=282)break
  }
  ctx.fillStyle=text?'#334b65':'#767c72'
  lines.forEach((line,i)=>ctx.fillText(line,32,32+size+i*size*1.26))
  ctx.restore()
}

export function NoteReplyEditor({initial,onSave,onClose}:{
  initial:string,onSave:(reply:string)=>void,onClose:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [draft,setDraft]=useState(initial)
  const tooManyLines=draft.trim().split('\n').length>4
  useLayoutEffect(()=>{
    const element=dialog.current!
    element.showModal()
    return ()=>element.close()
  },[])
  return <dialog ref={dialog} className="note-editor" aria-label="写纸条" onCancel={onClose}>
    <form onSubmit={event=>{
      event.preventDefault()
      if(!tooManyLines)onSave(draft.trim())
    }}>
      <div className="note-pages">
        <div className="note-question">{noteQuestion}<small>—— 看山</small></div>
        <label className="note-writing">我的回信
          <textarea autoFocus value={draft} onChange={e=>setDraft(e.target.value)} maxLength={48}
            placeholder="在这里落笔…" aria-invalid={tooManyLines}/>
        </label>
      </div>
      <div className="note-actions"><small role="status">{tooManyLines?'纸面最多写四行':draft.length+' / 48'}</small>
        <button type="button" onClick={onClose}>取消</button>
        <button type="submit" disabled={tooManyLines}>写好了</button>
      </div>
    </form>
  </dialog>
}
