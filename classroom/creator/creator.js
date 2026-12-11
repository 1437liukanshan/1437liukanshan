/*
 * 你画我猜 · 连续画册页（开发者自己的分页创作）
 *
 * - 一页一幅画一条答案，保存后自动进入下一页；「上一页」可以回看和修改。
 * - 下一页已有作品会加载原作品，不会覆盖。
 * - 只有存在有效笔迹且答案不为空才允许保存；保存失败保留画布与页码。
 * - 画纸的触控、掌误触抑制与笔迹录制在 paper.js，与一起出题页共用。
 */
import { createPaper, PAGE_ASPECT } from './paper.js'
import { parseAnswers, formatAnswers } from './answers.js'

const DRAFT_KEY = 'classroom.creator.draft.v1'

const canvas = document.getElementById('paper')
const wrap = document.querySelector('.paper-wrap')
const pageEl = document.getElementById('page-no')
const countEl = document.getElementById('saved-count')
const statusEl = document.getElementById('status')
const answerEl = document.getElementById('answer')
const clearBtn = document.getElementById('clear')
const prevBtn = document.getElementById('prev')
const saveBtn = document.getElementById('save')

let page = 1
let savedCount = 0
let loadedId = null           // 当前页在题库中的 id；新页为 null
let dirty = false
let saving = false
const cache = new Map()       // page -> question
let draftTimer = 0

const paper = createPaper(canvas, wrap, {
  onDraw() {
    dirty = true
    setStatus('')
    scheduleDraft()
  }
})

/* ---------- 界面状态 ---------- */

function setStatus(text, tone) {
  statusEl.textContent = text || ''
  if (tone) statusEl.setAttribute('data-tone', tone)
  else statusEl.removeAttribute('data-tone')
}

function syncButtons() {
  prevBtn.disabled = saving || page <= 1
  saveBtn.disabled = saving
  clearBtn.disabled = saving
  answerEl.disabled = saving
}

function setBusy(busy) {
  saving = busy
  syncButtons()
  saveBtn.textContent = busy ? '正在保存…' : '保存并下一页'
}

function refreshMeta() {
  pageEl.textContent = String(page)
  countEl.textContent = String(savedCount)
}

/* ---------- 未保存草稿（只兜底本机误刷新） ---------- */

function scheduleDraft() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(writeDraft, 700)
}

function writeDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ page, answer: answerEl.value, strokes: paper.strokes() }))
  } catch { /* 无痕模式或配额不足时忽略 */ }
}

function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* 忽略 */ }
}

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

/* ---------- 题库读写 ---------- */

function request(url, options) {
  return fetch(url, options).then(res => res.json().catch(() => null).then(data => {
    if (!res.ok) {
      const message = (data && (data.message || data.error)) || ('HTTP ' + res.status)
      const error = new Error(message)
      error.status = res.status
      error.data = data
      throw error
    }
    return data
  }))
}

function showQuestion(question) {
  paper.load(question && Array.isArray(question.strokes) ? question.strokes : [])
  loadedId = question ? question.id : null
  answerEl.value = question ? formatAnswers(question) : ''
  dirty = false
  refreshMeta()
  syncButtons()
}

function maybeRestoreDraft() {
  if (paper.strokes().length) return
  const draft = readDraft()
  if (!draft || draft.page !== page || !Array.isArray(draft.strokes) || !draft.strokes.length) return
  paper.load(draft.strokes)
  answerEl.value = draft.answer || ''
  dirty = true
  setStatus('已恢复上一次未保存的草稿（第 ' + page + ' 页）。')
}

function goTo(next) {
  if (saving) return Promise.resolve()
  page = Math.max(1, next)
  const cached = cache.get(page)
  if (cached) {
    showQuestion(cached)
    return Promise.resolve()
  }
  return request('/api/quiz/page/' + page).then(data => {
    const question = data && data.question ? data.question : null
    if (question) cache.set(page, question)
    showQuestion(question)
  }).catch(error => {
    showQuestion(null)
    setStatus('读取第 ' + page + ' 页失败：' + error.message + '。仍可绘画，保存时会再次尝试。', 'error')
  })
}

function saveAndNext() {
  if (saving) return
  if (loadedId && !dirty) {          // 旧页未做改动，直接往后翻
    goTo(page + 1)
    return
  }
  if (!paper.hasInk()) {
    setStatus('画布还没有有效笔迹，先画一幅画。', 'warn')
    return
  }
  const answers = parseAnswers(answerEl.value)
  if (!answers.length) {
    setStatus('请填写这幅画的答案再保存。', 'warn')
    answerEl.focus()
    return
  }
  const payload = {
    page,
    id: loadedId || undefined,
    answer: answers[0],
    accept: answers.slice(1),
    aspect: PAGE_ASPECT,
    strokes: paper.strokes()
  }
  setBusy(true)
  setStatus('正在保存第 ' + page + ' 页…')
  request('/api/quiz/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(data => {
    const question = data.question
    cache.set(page, question)
    loadedId = question.id
    if (typeof data.count === 'number') savedCount = data.count
    clearDraft()
    dirty = false
    refreshMeta()
    const savedPage = page
    setBusy(false)
    return goTo(savedPage + 1).then(() => setStatus('第 ' + savedPage + ' 页已保存。'))
  }).catch(error => {
    setBusy(false)
    setStatus('保存失败：' + error.message + '。画布内容仍然保留，请检查电脑端服务后重试。', 'error')
  })
}

/* ---------- 事件 ---------- */

clearBtn.addEventListener('click', () => {
  if (saving) return
  if (!paper.strokes().length) { setStatus('画布已经是空的。'); return }
  if (!window.confirm('清空这一页的画？笔迹录制也会一起清除，答案会保留。')) return
  paper.reset()
  dirty = true
  clearDraft()
  syncButtons()
  setStatus('画布已清空。')
})

prevBtn.addEventListener('click', () => {
  if (saving || page <= 1) return
  if (dirty && paper.hasInk() && !window.confirm('这一页的改动还没保存，仍然返回上一页？')) return
  goTo(page - 1)
  setStatus('')
})

saveBtn.addEventListener('click', saveAndNext)

answerEl.addEventListener('input', () => {
  dirty = true
  scheduleDraft()
})
answerEl.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); answerEl.blur() }
})

document.addEventListener('gesturestart', event => event.preventDefault())
window.addEventListener('resize', () => paper.layout())
window.addEventListener('orientationchange', () => setTimeout(() => paper.layout(), 250))
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => paper.layout())

/* ---------- 启动 ---------- */

function boot() {
  paper.layout()
  syncButtons()
  refreshMeta()
  request('/api/quiz/pages').then(data => {
    const pages = Array.isArray(data.pages) ? data.pages : []
    savedCount = typeof data.count === 'number' ? data.count : pages.length
    let maxPage = 0
    for (const entry of pages) maxPage = Math.max(maxPage, Number(entry.page) || 0)
    refreshMeta()
    goTo(maxPage + 1).then(maybeRestoreDraft)
  }).catch(error => {
    setStatus('未能连接题库服务（' + error.message + '）。请确认电脑端服务已启动，页面仍可绘画。', 'error')
    goTo(1).then(maybeRestoreDraft)
  })
}

boot()
