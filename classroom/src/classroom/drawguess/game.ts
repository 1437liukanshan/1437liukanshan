// 你画我猜的回合状态：随机抽题、判题、跳过、下一题与角色台词。
// 与五子棋一样由宿主（main.tsx）持有状态，Classroom 只负责场景与事件。
import { pickQuestion } from './bank'
import type { DrawQuestion } from './bank'
import { judgeGuess } from './judge'

export type DrawPhase = 'loading' | 'empty' | 'drawing' | 'guessed' | 'revealed'
export type DrawMessageKind = 'invite' | 'right' | 'wrong' | 'answer' | 'empty' | 'error'
export type DrawMessage = { kind: DrawMessageKind; text: string }

export type DrawState = {
  phase: DrawPhase
  questions: DrawQuestion[]
  used: string[]
  current: DrawQuestion | null
  message: DrawMessage | null
  lastLine: string | null
  drawn: boolean       // 当前这题是否已经播完
  round: number
  replay: number       // 每次自增表示从头重播
}

export type DrawEvent =
  | { type: 'loaded'; questions: DrawQuestion[] }
  | { type: 'failed'; message: string }
  | { type: 'next' }
  | { type: 'guess'; text: string }
  | { type: 'reveal' }
  | { type: 'replay' }
  | { type: 'drawn' }
  | { type: 'quit' }

// 猜对与猜错的台词按用户给定文案，随机挑选且避免连续重复。
export const RIGHT_LINES = [
  '哇，这么快就猜到了？',
  '看来我的画技还是不错的嘛。',
  '嘘，小声点，老师还在上课呢。',
  '可以啊，下一题我画难一点。'
]
export const WRONG_LINES = [
  '不对不对，再看看。',
  '我画得有那么抽象吗？',
  '等一下，我还没画完呢。',
  '再猜一次嘛。'
]
export const INVITE_LINES = [
  '猜猜我画的是什么？',
  '喏，刚画的，敢不敢猜？'
]

export const EMPTY_TEXT = '草稿纸上还没有画好的题目。等创作者在平板上画几道，再回来猜吧。'

export const initialDrawState: DrawState = {
  phase: 'loading',
  questions: [],
  used: [],
  current: null,
  message: null,
  lastLine: null,
  drawn: false,
  round: 0,
  replay: 0
}

function pickLine(lines: string[], avoid: string | null, random: () => number): string {
  const pool = lines.length > 1 ? lines.filter(line => line !== avoid) : lines
  const index = Math.max(0, Math.min(pool.length - 1, Math.floor(random() * pool.length)))
  return pool[index] ?? lines[0]
}

// 宿主用 useReducer(drawReducer, initialDrawState)；random 单独开一个入口方便测试。
export function drawReducer(state: DrawState, event: DrawEvent): DrawState {
  return applyDrawEvent(state, event, Math.random)
}

export function applyDrawEvent(state: DrawState, event: DrawEvent, random: () => number): DrawState {
  switch (event.type) {
    case 'loaded': {
      const questions = event.questions
      if (!questions.length) {
        return { ...state, phase: 'empty', questions, message: { kind: 'empty', text: EMPTY_TEXT } }
      }
      const pick = pickQuestion(questions, [], state.current?.id ?? null, random)
      if (!pick.question) {
        return { ...state, phase: 'empty', questions, message: { kind: 'empty', text: EMPTY_TEXT } }
      }
      const line = pickLine(INVITE_LINES, state.lastLine, random)
      return {
        ...state,
        phase: 'drawing',
        questions,
        used: pick.used,
        current: pick.question,
        message: { kind: 'invite', text: line },
        lastLine: line,
        drawn: false,
        round: 1,
        replay: state.replay + 1
      }
    }

    case 'failed':
      return { ...state, phase: 'empty', message: { kind: 'error', text: event.message } }

    case 'next': {
      if (!state.questions.length) return state
      const pick = pickQuestion(state.questions, state.used, state.current?.id ?? null, random)
      if (!pick.question) return state
      const line = pickLine(INVITE_LINES, state.lastLine, random)
      return {
        ...state,
        phase: 'drawing',
        used: pick.used,
        current: pick.question,
        message: { kind: 'invite', text: line },
        lastLine: line,
        drawn: false,
        round: pick.roundDone ? state.round + 1 : state.round,
        replay: state.replay + 1
      }
    }

    case 'guess': {
      if (state.phase !== 'drawing' || !state.current) return state
      if (judgeGuess(event.text, state.current)) {
        const line = pickLine(RIGHT_LINES, state.lastLine, random)
        return { ...state, phase: 'guessed', message: { kind: 'right', text: line }, lastLine: line }
      }
      const line = pickLine(WRONG_LINES, state.lastLine, random)
      return { ...state, message: { kind: 'wrong', text: line }, lastLine: line }
    }

    case 'reveal': {
      if (state.phase !== 'drawing' || !state.current) return state
      return {
        ...state,
        phase: 'revealed',
        message: { kind: 'answer', text: `答案是「${state.current.answer}」。` }
      }
    }

    case 'replay':
      return { ...state, drawn: false, replay: state.replay + 1 }

    case 'drawn':
      return state.phase === 'drawing' && !state.drawn ? { ...state, drawn: true } : state

    case 'quit':
      return { ...initialDrawState }

    default:
      return state
  }
}
