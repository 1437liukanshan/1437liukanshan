// 跨场景记忆：教室发生的事，十年后的办公室里他还记得。
export type Memory = {
  notesReceived: number
  noteBacks: number
  rpsPlays: number
  rpsWins: number
  lastVisit: 'classroom' | 'office' | null
}

type SceneHost = Window & { world?: { readMemory(): Memory | null, saveMemory(memory: Memory): void } }

function desktopHost() {
  try { return (window.parent as SceneHost).world } catch { return undefined }
}

const KEY = 'kanshan.memory.v1'

const empty: Memory = { notesReceived: 0, noteBacks: 0, rpsPlays: 0, rpsWins: 0, lastVisit: null }

export function readMemory(): Memory {
  try {
    const saved = desktopHost()?.readMemory()
    if (saved) return saved
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...empty }
    const parsed = JSON.parse(raw) as Partial<Memory>
    return { ...empty, ...parsed }
  } catch {
    return { ...empty }
  }
}

export function remember(patch: Partial<Memory>): Memory {
  const next = { ...readMemory(), ...patch }
  desktopHost()?.saveMemory(next)
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* 隐私模式下静默失败 */ }
  return next
}

/** 办公室开场白：按教室记忆决定他说的第一句话 */
export function officeOpening(memory: Memory): string {
  if (memory.noteBacks > 0) return '来啦？你当年扔回来的那张纸条，我还夹在笔记本里。坐会儿？'
  if (memory.notesReceived > 0) return '来啦？上次那张纸条，你还没回我呢。坐会儿？'
  return '你直接来了？我还以为你会先问我十年后的事。坐会儿？'
}
