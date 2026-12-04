/*
 * 你画我猜 · 一起出题页（/join）
 *
 * 电脑端保存着 200 道题的固定词表。谁打开这个页面，就会分到一个还没人画过的词：
 * 画完提交，这个词就算完成，不会再派给别人；提交后自动给下一个词。
 * 不想画当前这个词可以点「换一个」。
 * 画纸的触控与笔迹录制在 paper.js，与连续画册页共用。
 */
import { createPaper, PAGE_ASPECT } from './paper.js'

const DRAFT_KEY = 'classroom.join.draft.v2'
const DEVICE_KEY = 'classroom.join.device'

const canvas = document.getElementById('paper')
const wrap = document.querySelector('.paper-wrap')
const statusEl = document.getElementById('status')
const doneEl = document.getElementById('done-count')
const totalEl = document.getElementById('total-count')
const wordCard = document.getElementById('word-card')
const wordText = document.getElementById('word-text')
const swapBtn = document.getElementById('swap')
const clearBtn = document.getElementById('clear')
const submitBtn = document.getElementById('submit')

let word = null            // 当前分到的词 { id, word, accept, category }
let progress = { total: 200, done: 0 }
let busy = false
let draftTimer = 0

const paper = createPaper(canvas, wrap, {
  onDraw() {
    setStatus('')
    scheduleDraft()
  }
})

function deviceId() {
  try {
    let id = sessionStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = 'd' + Math.random().toString(36).slice(2, 10)
      sessionStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'd' + Math.random().toString(36).slice(2, 10)
  }
}

const DEVICE = deviceId()

/* ---------- 界面 ---------- */

function setStatus(text, tone) {
  statusEl.textContent = text || ''
  if (tone) statusEl.setAttribute('data-tone', tone)
  else statusEl.removeAttribute('data-tone')
}

function setBusy(next) {
  busy = next
  submitBtn.disabled = next || !word
  clearBtn.disabled = next || !word
  swapBtn.disabled = next
  submitBtn.textContent = next ? '正在提交…' : '画好了，提交'
}

function showProgress() {
  doneEl.textContent = String(progress.done)
  totalEl.textContent = String(progress.total)
}

function showWord(next) {
  word = next
  if (next) {
    wordCard.dataset.state = 'ready'
    wordCard.querySelector('.word-label').textContent = next.category ? '请画这个 · ' + next.category : '请画这个'
    wordText.textContent = next.word
    swapBtn.hidden = false
    paper.layout()
  } else {
    wordCard.dataset.state = 'done'
    wordCard.querySelector('.word-label').textContent = '词表画完了'
    wordText.textContent = progress.total > 0 ? '两百道题都画完了，去游戏里玩吧。' : '还没有词表，请先让电脑端放好 words.json。'
    swapBtn.hidden = true
  }
  setBusy(false)
}

/* ---------- 草稿兜底 ---------- */

function scheduleDraft() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(writeDraft, 700)
}

function writeDraft() {
  if (!word) return
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ wordId: word.id, strokes: paper.strokes() }))
  } catch { /* 忽略 */ }
}

function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* 忽略 */ }
}

function restoreDraft() {
  if (!word || paper.strokes().length) return
  let draft = null
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    draft = raw ? JSON.parse(raw) : null
  } catch { draft = null }
  if (!draft || draft.wordId !== word.id || !Array.isArray(draft.strokes) || !draft.strokes.length) return
  paper.load(draft.strokes)
  setStatus('接着上次没画完的「' + word.word + '」继续画。')
}

/* ---------- 取词与提交 ---------- */

function loadWord(fresh, note) {
  setBusy(true)
  setStatus(fresh ? '换一个词……' : '')
  return fetch('/api/words/next?device=' + encodeURIComponent(DEVICE) + (fresh ? '&fresh=1' : ''))
    .then(res => res.json().then(data => {
      if (!res.ok) throw new Error((data && (data.message || data.error)) || ('HTTP ' + res.status))
      return data
    }))
    .then(data => {
      progress = data.progress || progress
      showProgress()
      paper.reset()
      clearDraft()
      showWord(data.word)
      if (data.word) {
        restoreDraft()
        if (!paper.strokes().length) setStatus(note || '画完点「画好了，提交」，会自动给你下一个词。')
      } else {
        setStatus('')
      }
    })
    .catch(error => {
      setBusy(false)
      setStatus('取词失败：' + error.message + '。检查电脑端服务后再试。', 'error')
    })
}

function submit() {
  if (busy) return
  if (!word) { setStatus('现在没有可画的词。', 'warn'); return }
  if (!paper.hasInk()) { setStatus('先画点东西再提交。', 'warn'); return }
  setBusy(true)
  setStatus('正在交给电脑上的题库……')
  fetch('/api/quiz/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wordId: word.id, device: DEVICE, aspect: PAGE_ASPECT, strokes: paper.strokes() })
  }).then(res => res.json().catch(() => null).then(data => {
    if (!res.ok) {
      const error = new Error((data && (data.message || data.error)) || ('HTTP ' + res.status))
      error.status = res.status
      throw error
    }
    return data
  })).then(data => {
    progress = { ...progress, done: progress.done + 1 }
    showProgress()
    const done = word.word
    paper.reset()
    clearDraft()
    setBusy(false)
    loadWord(false, '「' + done + '」收下了，这是第 ' + data.question.page + ' 道。')
  }).catch(error => {
    setBusy(false)
    if (error.status === 409) {
      setStatus(error.message + '。给你换一个词。', 'warn')
      loadWord(true)
      return
    }
    setStatus('没交上去：' + error.message + '。画还在，等会儿再点一次。', 'error')
  })
}

/* ---------- 事件 ---------- */

submitBtn.addEventListener('click', submit)

swapBtn.addEventListener('click', () => {
  if (busy) return
  if (paper.hasInk() && !window.confirm('换一个词？这张还没提交的画会清掉。')) return
  loadWord(true)
})

clearBtn.addEventListener('click', () => {
  if (busy) return
  if (!paper.strokes().length) { setStatus('画布已经是空的。'); return }
  if (!window.confirm('清空这张画？')) return
  paper.reset()
  clearDraft()
  setStatus('画布已清空。')
})

document.addEventListener('gesturestart', event => event.preventDefault())
window.addEventListener('resize', () => paper.layout())
window.addEventListener('orientationchange', () => setTimeout(() => paper.layout(), 250))
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => paper.layout())

// 还没动笔就离开时把词放回去，别人马上能画；已经画了则保留，避免白画。
window.addEventListener('pagehide', () => {
  if (paper.hasInk() || !word) return
  try {
    const body = JSON.stringify({ device: DEVICE })
    if (navigator.sendBeacon) navigator.sendBeacon('/api/words/release', new Blob([body], { type: 'application/json' }))
  } catch { /* 忽略 */ }
})

/* ---------- 启动 ---------- */

paper.layout()
setBusy(true)
loadWord(false)
