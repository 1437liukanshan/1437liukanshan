// 本地判题：只做字符串匹配，不调用任何模型。
// 规则：忽略首尾与中间空白、无关标点、英文大小写与全角字符；
// 必须与标准答案或某个可接受答案完全一致，部分文字重合不算猜对。
import type { DrawQuestion } from './bank'

const PUNCTUATION = /[\s\u3000，。、！？；：""''（）《》〈〉【】「」『』…—–·～,.!?;:'"()[\]{}<>~`@#$%^&*_+=|\\/\-]+/g

export function normalizeAnswer(value: string): string {
  return String(value ?? '')
    .replace(/[\uFF01-\uFF5E]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .toLowerCase()
    .replace(PUNCTUATION, '')
}

export function judgeGuess(guess: string, question: Pick<DrawQuestion, 'answer' | 'accept'>): boolean {
  const normalized = normalizeAnswer(guess)
  if (!normalized) return false
  return [question.answer, ...(question.accept || [])].some(target => normalizeAnswer(target) === normalized)
}
