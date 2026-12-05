// 你画我猜的纸面控件：只负责输入、反馈与按钮，不碰三维场景。
import { useEffect, useState, type FormEvent } from 'react'
import type { DrawState } from './game'
import './drawguess.css'

export function DrawGuessPanel({ state, onGuess, onNext, onReveal, onReplay, onQuit, onReload }: {
  state: DrawState
  onGuess: (text: string) => void
  onNext: () => void
  onReveal: () => void
  onReplay: () => void
  onQuit: () => void
  onReload?: () => void
}) {
  const [draft, setDraft] = useState('')

  // 换题后清空输入，避免上一题的答案留在框里。
  useEffect(() => { setDraft('') }, [state.current?.id])

  function submit(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    onGuess(text)
    setDraft('')
  }

  return <section className="drawguess-panel" aria-label="草稿纸你画我猜">
    <div className="drawguess-head">
      <strong>草稿纸你画我猜</strong>
      <button type="button" onClick={onQuit}>收起</button>
    </div>

    {state.phase === 'loading' && <p role="status">正在翻开草稿纸……</p>}

    {state.phase === 'empty' && <>
      <p role="status">{state.message?.text}</p>
      {onReload && <button type="button" className="drawguess-reload" onClick={onReload}>再翻一次</button>}
    </>}

    {state.current && state.phase !== 'empty' && <>
      <p className="drawguess-speaker">刘看山</p>
      <p className="drawguess-line" role="status">{state.message?.text}</p>
      {!state.drawn && <p className="drawguess-drawing">笔尖还在纸上动……</p>}

      {state.phase === 'drawing' && <form onSubmit={submit}>
        <input value={draft} onChange={event => setDraft(event.target.value)} aria-label="猜猜画的是什么"
          placeholder="你猜他画的是什么？" autoComplete="off" autoCapitalize="off" spellCheck={false}
          onKeyDown={event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault() }} />
        <button type="submit" disabled={!draft.trim()}>确认</button>
      </form>}

      {state.phase === 'guessed' && <p className="drawguess-answer">答案：{state.current.answer}</p>}

      <div className="drawguess-actions">
        <button type="button" onClick={onReplay}>重新播放</button>
        {state.phase === 'drawing' && <button type="button" onClick={onReveal}>跳过并看答案</button>}
        {(state.phase === 'guessed' || state.phase === 'revealed') && <button type="button" className="primary" onClick={onNext}>下一题</button>}
      </div>
    </>}
  </section>
}
