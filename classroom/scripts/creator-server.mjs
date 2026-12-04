#!/usr/bin/env node
/*
 * 你画我猜 · 本地题库服务（零依赖）
 *
 * 作用
 * - 在局域网内提供平板创作者网页：    http://<电脑局域网IP>:5180/
 * - 接收创作者网页保存的画题，写入电脑端项目题库 JSON
 * - 提供游戏端读取题库的只读接口
 *
 * 数据
 * - 主文件：quiz-bank/quiz-bank.json（唯一需要备份的文件）
 * - 镜像：  public/quiz-bank/quiz-bank.json（vite dev:5173 直接读取）
 *          dist/quiz-bank/quiz-bank.json  （vite preview:5194 直接读取，存在时才写）
 *
 * 安全
 * - 只监听本机与局域网地址；接口拒绝来自公网地址的请求。
 * - 不对外暴露任何公网端口，不做账号系统。
 *
 * 用法
 *   node scripts/creator-server.mjs            # 默认 0.0.0.0:5180
 *   CREATOR_PORT=5181 node scripts/creator-server.mjs
 */
import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { networkInterfaces } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const CREATOR_DIR = join(ROOT, 'creator')
const BANK_FILE = join(ROOT, 'quiz-bank', 'quiz-bank.json')
const WORDS_FILE = process.env.CREATOR_WORDS ? resolve(process.env.CREATOR_WORDS) : join(ROOT, 'quiz-bank', 'words.json')
const CLAIMS_FILE = join(ROOT, 'quiz-bank', 'claims.json')
const CLAIM_TTL = 30 * 60 * 1000
const MIRRORS = [
  join(ROOT, 'public', 'quiz-bank', 'quiz-bank.json'),
  join(ROOT, 'dist', 'quiz-bank', 'quiz-bank.json')
]
const PORT = Number(process.env.CREATOR_PORT || 5180)
const HOST = process.env.CREATOR_HOST || '0.0.0.0'
const BODY_LIMIT = 8 * 1024 * 1024

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
}

/* ---------------- 题库 ---------------- */

function emptyBank() {
  return { version: 1, updatedAt: new Date().toISOString(), pages: [] }
}

function summary(question) {
  return {
    page: question.page,
    id: question.id,
    answer: question.answer,
    accept: question.accept || [],
    updatedAt: question.updatedAt,
    strokes: question.strokes.length
  }
}

function sortedPages(bank) {
  return bank.pages.slice().sort((a, b) => a.page - b.page)
}

function normalizeBank(raw) {
  const bank = emptyBank()
  if (!raw || !Array.isArray(raw.pages)) return bank
  bank.version = Number(raw.version) || 1
  bank.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : bank.updatedAt
  for (const entry of raw.pages) {
    if (!entry || !Number.isInteger(entry.page) || entry.page < 1) continue
    if (typeof entry.answer !== 'string' || !entry.answer.trim()) continue
    if (!Array.isArray(entry.strokes) || !entry.strokes.length) continue
    bank.pages.push({
      id: typeof entry.id === 'string' && entry.id ? entry.id : randomUUID(),
      page: entry.page,
      answer: entry.answer.trim(),
      accept: Array.isArray(entry.accept) ? entry.accept.filter(a => typeof a === 'string') : [],
      aspect: Number(entry.aspect) || 1.6,
      width: Number(entry.width) || 1000,
      height: Number(entry.height) || 625,
      strokes: entry.strokes,
      wordId: typeof entry.wordId === 'string' && entry.wordId ? entry.wordId : null,
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString()
    })
  }
  return bank
}

async function loadBank() {
  try {
    const raw = await readFile(BANK_FILE, 'utf8')
    return normalizeBank(JSON.parse(raw))
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[题库] 读取失败，改用空题库：', err.message)
    return emptyBank()
  }
}

async function writeJson(file, text) {
  await mkdir(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, file)
}

async function persistBank(bank) {
  bank.updatedAt = new Date().toISOString()
  const text = JSON.stringify(bank, null, 1) + '\n'
  await writeJson(BANK_FILE, text)
  for (const mirror of MIRRORS) {
    // 只在目标目录已存在时写镜像，避免凭空建出 dist。
    if (!existsSync(dirname(mirror))) continue
    try {
      await writeFile(mirror, text, 'utf8')
    } catch (err) {
      console.warn('[题库] 镜像写入失败', mirror, err.message)
    }
  }
  return text
}

/* ---------------- 固定词表与认领 ---------------- */

// 200 道题的目标词表。谁都可以画，但同一个词只会被派发一次。
async function loadWords() {
  try {
    const data = JSON.parse(await readFile(WORDS_FILE, 'utf8'))
    return Array.isArray(data.words) ? data.words.filter(entry => entry && entry.id && entry.word) : []
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[词表] 读取失败：', error.message)
    return []
  }
}

async function loadClaims() {
  try {
    const data = JSON.parse(await readFile(CLAIMS_FILE, 'utf8'))
    if (data && typeof data.claims === 'object' && data.claims !== null && !Array.isArray(data.claims)) return data
    return { version: 1, claims: {} }
  } catch {
    return { version: 1, claims: {} }
  }
}

async function saveClaims(data) {
  data.updatedAt = new Date().toISOString()
  await writeJson(CLAIMS_FILE, JSON.stringify(data, null, 1) + '\n')
}

const normalizeWord = value => String(value || '').trim().toLowerCase()

// 题库里已经画完的词：优先认 wordId，兼容没有 wordId 的旧题按答案匹配。
function doneWords(bank, words) {
  const done = new Set()
  const byId = new Map(words.map(entry => [entry.id, entry]))
  const byWord = new Map(words.map(entry => [normalizeWord(entry.word), entry]))
  for (const question of bank.pages) {
    if (question.wordId && byId.has(question.wordId)) { done.add(question.wordId); continue }
    const matched = byWord.get(normalizeWord(question.answer))
    if (matched) done.add(matched.id)
  }
  return done
}

function wordProgress(words, done, claims) {
  return { total: words.length, done: done.size, claimed: Object.keys(claims).length }
}

async function releaseClaims(predicate) {
  const data = await loadClaims()
  let changed = false
  for (const [id, claim] of Object.entries(data.claims)) {
    if (predicate(id, claim)) { delete data.claims[id]; changed = true }
  }
  if (changed) await saveClaims(data)
}

// 取下一个词：跳过已画和已被别人认领的；同一个设备重复请求会拿到同一个词。
async function nextWord(device, fresh) {
  const words = await loadWords()
  if (!words.length) return { word: null, progress: { total: 0, done: 0, claimed: 0 } }

  const bank = await loadBank()
  const done = doneWords(bank, words)
  const data = await loadClaims()
  const now = Date.now()
  let changed = false

  for (const [id, claim] of Object.entries(data.claims)) {
    if (!claim || !claim.device || now - claim.at > CLAIM_TTL || done.has(id)) {
      delete data.claims[id]
      changed = true
    }
  }

  let mineId = Object.keys(data.claims).find(id => data.claims[id].device === device)
  let excludedId = null
  if (mineId && fresh) {
    excludedId = mineId          // 换一个词时不要又给回同一个
    delete data.claims[mineId]
    mineId = undefined
    changed = true
  }

  if (!mineId) {
    const free = words.find(entry => !done.has(entry.id) && !data.claims[entry.id] && entry.id !== excludedId)
    if (!free) {
      // 只剩刚放回去的那个词时，继续用它，不要把"没词了"报给用户。
      if (!excludedId) {
        if (changed) await saveClaims(data)
        return { word: null, progress: wordProgress(words, done, data.claims) }
      }
      data.claims[excludedId] = { device, at: now }
      mineId = excludedId
      changed = true
    } else {
      data.claims[free.id] = { device, at: now }
      mineId = free.id
      changed = true
    }
  } else {
    data.claims[mineId].at = now
    changed = true
  }

  if (changed) await saveClaims(data)
  const word = words.find(entry => entry.id === mineId) || null
  return {
    word: word ? { id: word.id, word: word.word, accept: word.accept || [], category: word.category || '' } : null,
    progress: wordProgress(words, done, data.claims)
  }
}

/* ---------------- 校验 ---------------- */

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateContent(body) {
  const problem = message => Object.assign(new Error(message), { status: 400 })
  if (!body || typeof body !== 'object') throw problem('请求体必须是 JSON 对象')

  const answer = typeof body.answer === 'string' ? body.answer.trim() : ''
  if (!answer) throw problem('answer 不能为空')
  if (answer.length > 80) throw problem('answer 不能超过 80 个字')

  const accept = []
  if (body.accept != null) {
    if (!Array.isArray(body.accept)) throw problem('accept 必须是字符串数组')
    for (const item of body.accept) {
      if (typeof item !== 'string') continue
      const text = item.trim()
      if (text && !accept.includes(text) && accept.length < 10) accept.push(text.slice(0, 80))
    }
  }

  if (!Array.isArray(body.strokes) || body.strokes.length === 0) throw problem('strokes 不能为空')
  if (body.strokes.length > 3000) throw problem('笔迹笔画过多')

  const strokes = []
  let totalPoints = 0
  for (const stroke of body.strokes) {
    if (!stroke || !isFiniteNumber(stroke.startMs) || stroke.startMs < 0) throw problem('每一笔都需要 startMs')
    if (!Array.isArray(stroke.points) || stroke.points.length === 0) throw problem('每一笔都需要 points')
    const points = []
    for (const point of stroke.points) {
      if (!Array.isArray(point) || point.length < 3) throw problem('坐标点格式应为 [x, y, t]')
      const [x, y, t] = point
      if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(t)) throw problem('坐标点必须是数字')
      if (x < 0 || x > 1 || y < 0 || y > 1) throw problem('坐标必须归一化到 0 到 1')
      if (t < 0 || t > 600000) throw problem('单个坐标点的时间戳超出范围')
      points.push([Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000, Math.round(t)])
      totalPoints++
    }
    strokes.push({ startMs: Math.round(stroke.startMs), points })
  }
  if (totalPoints < 2) throw problem('笔迹点太少')

  const aspect = isFiniteNumber(body.aspect) && body.aspect >= 0.5 && body.aspect <= 3 ? body.aspect : 1.6
  const width = Math.round(1000)
  return {
    answer,
    accept,
    strokes,
    aspect,
    width,
    height: Math.round(width / aspect)
  }
}

// 连续画册页：按页码写入或更新，id 不匹配时拒绝覆盖。
function validatePage(body) {
  const content = validateContent(body)
  const problem = message => Object.assign(new Error(message), { status: 400 })
  const page = Number(body.page)
  if (!Number.isInteger(page) || page < 1 || page > 9999) throw problem('page 必须是 1 到 9999 的整数')
  return { ...content, page, id: typeof body.id === 'string' && body.id ? body.id : null }
}

// 所有写操作串行执行，避免两个人同时提交时拿到同一个页码。
let writeQueue = Promise.resolve()
function serialize(task) {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(() => {}, () => {})
  return run
}

// 一起出题页：每次提交都是新题，页码由电脑端顺延分配。
async function submitPage(input) {
  const bank = await loadBank()
  const page = bank.pages.reduce((max, entry) => Math.max(max, entry.page), 0) + 1
  const now = new Date().toISOString()
  const question = {
    id: randomUUID(),
    page,
    answer: input.answer,
    accept: input.accept,
    aspect: input.aspect,
    width: input.width,
    height: input.height,
    strokes: input.strokes,
    wordId: input.wordId || null,
    createdAt: now,
    updatedAt: now
  }
  bank.pages.push(question)
  await persistBank(bank)
  return { question, count: bank.pages.length }
}

async function savePage(input) {
  const bank = await loadBank()
  const existing = bank.pages.find(entry => entry.page === input.page)
  const now = new Date().toISOString()

  if (existing) {
    if (input.id !== existing.id) {
      const err = Object.assign(new Error('这一页已经有题目，未覆盖原有内容。请重新载入该页后再修改。'), { status: 409 })
      err.existing = summary(existing)
      throw err
    }
    existing.answer = input.answer
    existing.accept = input.accept
    existing.strokes = input.strokes
    existing.aspect = input.aspect
    existing.width = input.width
    existing.height = input.height
    existing.updatedAt = now
  } else {
    bank.pages.push({
      id: input.id || randomUUID(),
      page: input.page,
      answer: input.answer,
      accept: input.accept,
      aspect: input.aspect,
      width: input.width,
      height: input.height,
      strokes: input.strokes,
      createdAt: now,
      updatedAt: now
    })
  }

  await persistBank(bank)
  const question = bank.pages.find(entry => entry.page === input.page)
  return { question, count: bank.pages.length }
}

/* ---------------- 网络 ---------------- */

function isPrivateAddress(address) {
  if (!address) return false
  const raw = address.replace(/^::ffff:/i, '')
  if (raw === '::1' || raw === '127.0.0.1') return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw)
  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) || (a === 198 && (b === 18 || b === 19)) || (a === 100 && b >= 64 && b <= 127)
  }
  const lower = raw.toLowerCase()
  return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe8')
}

// 虚拟网卡（代理、虚拟交换机、容器）排在后面，优先显示真正的 Wi-Fi / 以太网地址。
const VIRTUAL_ADAPTER = /(meta|vethernet|virtual|vmware|virtualbox|tailscale|zerotier|loopback|bluetooth|npcap|tap|tun|docker|wsl|hyper-v)/i

function lanUrls(port) {
  const urls = []
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue
      urls.push({ name, url: `http://${address.address}:${port}/`, virtual: VIRTUAL_ADAPTER.test(name) })
    }
  }
  urls.sort((a, b) => Number(a.virtual) - Number(b.virtual))
  return urls
}

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET,POST,OPTIONS'
  })
  res.end(text)
}

function readBody(req) {
  return new Promise((accept, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => accept(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function serveStatic(req, res, pathname) {
  let relative = pathname === '/' || pathname === '/creator' ? '/index.html'
    : pathname === '/join' || pathname === '/creator/join' ? '/join.html'
    : pathname
  if (relative.startsWith('/creator/')) relative = relative.slice('/creator'.length)
  const file = resolve(CREATOR_DIR, '.' + normalize(relative))
  if (file !== CREATOR_DIR && !file.startsWith(CREATOR_DIR + sep)) {
    res.writeHead(403).end('forbidden')
    return
  }
  try {
    const info = await stat(file)
    if (!info.isFile()) throw new Error('not a file')
    res.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store'
    })
    createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found')
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  const pathname = decodeURIComponent(url.pathname)
  const method = req.method || 'GET'

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS'
    }).end()
    return
  }

  const isApi = pathname.startsWith('/api/') || pathname.startsWith('/quiz-bank/')
  if (isApi && !isPrivateAddress(req.socket.remoteAddress)) {
    sendJson(res, 403, { error: 'forbidden', message: '接口仅限本机或局域网访问' })
    return
  }

  try {
    if (pathname === '/api/health') {
      const bank = await loadBank()
      sendJson(res, 200, { ok: true, version: 1, count: bank.pages.length, bank: BANK_FILE })
      return
    }

    if (pathname === '/api/quiz/pages') {
      const bank = await loadBank()
      const pages = sortedPages(bank).map(summary)
      sendJson(res, 200, { version: bank.version, updatedAt: bank.updatedAt, count: pages.length, pages })
      return
    }

    if (pathname === '/api/quiz/bank.json' || pathname === '/quiz-bank/quiz-bank.json') {
      const bank = await loadBank()
      sendJson(res, 200, bank)
      return
    }

    const pageMatch = /^\/api\/quiz\/page\/(\d{1,4})$/.exec(pathname)
    if (pageMatch) {
      if (method !== 'GET') { sendJson(res, 405, { error: 'method', message: '只支持 GET' }); return }
      const bank = await loadBank()
      const question = bank.pages.find(entry => entry.page === Number(pageMatch[1])) || null
      sendJson(res, 200, { page: Number(pageMatch[1]), question, count: bank.pages.length })
      return
    }

    // 固定词表：取下一个词、查看进度、放弃当前词。
    if (pathname === '/api/words/next') {
      if (method !== 'GET') { sendJson(res, 405, { error: 'method', message: '只支持 GET' }); return }
      const device = String(url.searchParams.get('device') || '').slice(0, 80) || 'anonymous'
      const fresh = url.searchParams.get('fresh') === '1'
      const result = await serialize(() => nextWord(device, fresh))
      sendJson(res, 200, result)
      return
    }

    if (pathname === '/api/words/status') {
      const words = await loadWords()
      const bank = await loadBank()
      const data = await loadClaims()
      const done = doneWords(bank, words)
      sendJson(res, 200, { ...wordProgress(words, done, data.claims), words: words.length })
      return
    }

    if (pathname === '/api/words/release') {
      if (method !== 'POST') { sendJson(res, 405, { error: 'method', message: '只支持 POST' }); return }
      const text = await readBody(req)
      let body
      try { body = JSON.parse(text || '{}') } catch { body = {} }
      const device = String(body.device || '').slice(0, 80)
      if (device) await serialize(() => releaseClaims((id, claim) => claim.device === device))
      sendJson(res, 200, { ok: true })
      return
    }

    if (pathname === '/api/quiz/page' || pathname === '/api/quiz/submit') {
      if (method !== 'POST') { sendJson(res, 405, { error: 'method', message: '只支持 POST' }); return }
      const text = await readBody(req)
      let body
      try {
        body = JSON.parse(text || '{}')
      } catch {
        sendJson(res, 400, { error: 'json', message: '请求体不是合法 JSON' })
        return
      }
      if (pathname === '/api/quiz/submit') {
        // 带 wordId 的是固定词表出题：答案由电脑端按词表写死，客户端只交笔迹。
        let payload = body
        if (typeof body.wordId === 'string' && body.wordId) {
          const words = await loadWords()
          const word = words.find(entry => entry.id === body.wordId)
          if (!word) throw Object.assign(new Error('这个词不在词表里'), { status: 400 })
          const bank = await loadBank()
          if (doneWords(bank, words).has(word.id)) {
            throw Object.assign(new Error('这个词已经有人画过了，换一个吧'), { status: 409 })
          }
          payload = { ...body, answer: word.word, accept: word.accept || [] }
        }
        const input = validateContent(payload)
        const saved = await serialize(async () => {
          const result = await submitPage({ ...input, wordId: typeof body.wordId === 'string' ? body.wordId : null })
          if (body.wordId || body.device) {
            await releaseClaims((id, claim) => id === body.wordId || (body.device && claim.device === body.device))
          }
          return result
        })
        console.log(`[题库] 收到新题第 ${saved.question.page} 道「${saved.question.answer}」，共 ${saved.count} 题`)
        sendJson(res, 200, { ok: true, count: saved.count, question: saved.question })
        return
      }
      const input = validatePage(body)
      const saved = await serialize(() => savePage(input))
      console.log(`[题库] 已保存第 ${saved.question.page} 页「${saved.question.answer}」，共 ${saved.count} 题`)
      sendJson(res, 200, { ok: true, count: saved.count, question: saved.question, bank: BANK_FILE })
      return
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204).end()
      return
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' }).end('method not allowed')
      return
    }

    await serveStatic(req, res, pathname)
  } catch (err) {
    const status = err.status || 500
    if (status >= 500) console.error('[服务] 处理请求出错：', err)
    sendJson(res, status, {
      error: status === 409 ? 'conflict' : status === 400 ? 'invalid' : 'server',
      message: err.message || '服务出错',
      existing: err.existing
    })
  }
})

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。可以换一个端口：CREATOR_PORT=5181 node scripts/creator-server.mjs`)
  } else {
    console.error('[服务] 启动失败：', err)
  }
  process.exitCode = 1
})

server.listen(PORT, HOST, () => {
  const urls = lanUrls(PORT)
  const physical = urls.filter(item => !item.virtual)
  console.log('')
  console.log('你画我猜 · 创作者网页已启动')
  console.log(`  本机：        http://127.0.0.1:${PORT}/`)
  for (const item of urls) {
    const mark = item === physical[0] ? '   ← 平板用这个' : ''
    console.log(`  局域网(${item.name})： ${item.url}${mark}`)
  }
  if (!urls.length) console.log('  未找到局域网 IPv4 地址，请确认电脑已连接 Wi-Fi 或网线。')
  if (urls.length && !physical.length) console.log('  只找到虚拟网卡地址，平板可能连不上；请先让电脑连上 Wi-Fi。')
  console.log(`  题库文件：    ${BANK_FILE}`)
  console.log('  平板与电脑连同一个 Wi-Fi，用上面的局域网地址打开即可。Ctrl+C 停止。')
  console.log('')
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\n[题库] 服务已停止')
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 800)
  })
}
