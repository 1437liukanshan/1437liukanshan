// 你画我猜题库：读取电脑端创作工具生成的 JSON，做一次结构校验。
// 游戏端只消费归一化后的数据，任何损坏的题目都会被丢弃而不是抛错。
export const BANK_URL = '/quiz-bank/quiz-bank.json'
// 与创作者画布一致：画纸宽高固定 8:5，否则笔迹会变形。
export const PAGE_ASPECT = 1.6

export type DrawPoint = [number, number, number]
export type DrawStroke = { startMs: number; points: DrawPoint[] }
export type DrawQuestion = {
  id: string
  page: number
  answer: string
  accept: string[]
  aspect: number
  strokes: DrawStroke[]
  createdAt: string
  updatedAt: string
}

export type DrawBank = { version: number; updatedAt: string; pages: DrawQuestion[] }

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function parseStroke(raw: unknown): DrawStroke | null {
  if (!raw || typeof raw !== 'object') return null
  const stroke = raw as Partial<DrawStroke>
  if (!isNumber(stroke.startMs) || !Array.isArray(stroke.points) || !stroke.points.length) return null
  const points: DrawPoint[] = []
  for (const point of stroke.points) {
    if (!Array.isArray(point) || point.length < 3) continue
    const [x, y, t] = point as unknown[]
    if (!isNumber(x) || !isNumber(y) || !isNumber(t)) continue
    // 归一化坐标：越界的点直接丢掉，而不是画到纸外。
    if (x < 0 || x > 1 || y < 0 || y > 1 || t < 0) continue
    points.push([x, y, t])
  }
  if (!points.length) return null
  return { startMs: Math.max(0, stroke.startMs), points }
}

export function parseQuestion(raw: unknown): DrawQuestion | null {
  if (!raw || typeof raw !== 'object') return null
  const question = raw as Partial<DrawQuestion>
  if (typeof question.answer !== 'string' || !question.answer.trim()) return null
  if (!Array.isArray(question.strokes)) return null
  const strokes: DrawStroke[] = []
  for (const stroke of question.strokes) {
    const parsed = parseStroke(stroke)
    if (parsed) strokes.push(parsed)
  }
  if (!strokes.length) return null
  return {
    id: typeof question.id === 'string' && question.id ? question.id : `page-${question.page ?? 0}-${question.answer}`,
    page: isNumber(question.page) ? question.page : 0,
    answer: question.answer.trim(),
    accept: Array.isArray(question.accept) ? question.accept.filter((item): item is string => typeof item === 'string' && !!item.trim()) : [],
    aspect: isNumber(question.aspect) && question.aspect > 0.5 && question.aspect < 3 ? question.aspect : PAGE_ASPECT,
    strokes,
    createdAt: typeof question.createdAt === 'string' ? question.createdAt : '',
    updatedAt: typeof question.updatedAt === 'string' ? question.updatedAt : ''
  }
}

export function parseBank(raw: unknown): DrawQuestion[] {
  const pages = raw && typeof raw === 'object' ? (raw as DrawBank).pages : null
  if (!Array.isArray(pages)) return []
  const questions: DrawQuestion[] = []
  const seen = new Set<string>()
  for (const page of pages) {
    const question = parseQuestion(page)
    if (!question || seen.has(question.id)) continue
    seen.add(question.id)
    questions.push(question)
  }
  return questions.sort((a, b) => a.page - b.page)
}

export async function loadDrawBank(fetcher: typeof fetch = fetch, url = BANK_URL): Promise<DrawQuestion[]> {
  const response = await fetcher(`${url}?t=${Date.now()}`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`题库读取失败（HTTP ${response.status}）`)
  return parseBank(await response.json())
}

// 随机抽题：优先抽本轮还没出过的题；全部出完后进入下一轮，但不立刻重复当前这道。
export function pickQuestion(
  questions: DrawQuestion[],
  used: string[],
  current: string | null,
  random: () => number = Math.random
): { question: DrawQuestion | null; used: string[]; roundDone: boolean } {
  if (!questions.length) return { question: null, used: [], roundDone: false }
  const usedSet = new Set(used)
  let pool = questions.filter(question => !usedSet.has(question.id))
  let roundDone = false
  if (!pool.length) {
    roundDone = true
    pool = questions.filter(question => question.id !== current)
    if (!pool.length) pool = questions
  }
  const index = Math.min(pool.length - 1, Math.floor(random() * pool.length))
  const question = pool[Math.max(0, index)]
  const nextUsed = roundDone ? [question.id] : [...used, question.id]
  return { question, used: nextUsed, roundDone }
}
