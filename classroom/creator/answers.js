// 答案输入约定：用 /（或 、 , ｜）分隔多个可接受答案，第一个是标准答案。
// 连续画册页和一起出题页共用。

export function parseAnswers(raw) {
  const parts = String(raw || '').split(/[\/／,，、|]/)
  const seen = new Set()
  const result = []
  for (const part of parts) {
    const text = part.trim()
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(text)
    if (result.length >= 10) break
  }
  return result
}

export function formatAnswers(question) {
  if (!question) return ''
  return [question.answer].concat(question.accept || []).join(' / ')
}
