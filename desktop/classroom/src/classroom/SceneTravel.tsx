import { useEffect, useState } from 'react'

export type TravelTarget = 'office' | 'classroom'
type Options = { chat?: boolean }

/** 触发一次「十年后 / 那年夏天」转场，由 <SceneTravel/> 接管跳转 */
export function travel(target: TravelTarget, options: Options = {}) {
  window.dispatchEvent(new CustomEvent('scene-travel', { detail: { target, ...options } }))
}

export function urlFor(target: TravelTarget, options: Options = {}) {
  const base = target === 'office' ? '/?scene=office' : '/'
  return options.chat ? `${base}${base.includes('?') ? '&' : '?'}chat=1` : base
}

/** 全屏转场：先盖住画面，再跳到另一个场景 */
export function SceneTravel() {
  const [detail, setDetail] = useState<{ target: TravelTarget; chat?: boolean } | null>(null)
  useEffect(() => {
    let timer = 0
    const onTravel = (event: Event) => {
      const next = (event as CustomEvent<{ target: TravelTarget; chat?: boolean }>).detail
      if (!next) return
      setDetail(next)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => location.assign(urlFor(next.target, next)), 1600)
    }
    window.addEventListener('scene-travel', onTravel)
    return () => {
      window.removeEventListener('scene-travel', onTravel)
      window.clearTimeout(timer)
    }
  }, [])
  if (!detail) return null
  const office = detail.target === 'office'
  return <div className="scene-travel" role="status" aria-live="polite">
    <div className="scene-travel-card">
      <strong>{office ? '十年后' : '那年夏天'}</strong>
      <small>{office ? '城市还是这座，工位换成了他的。' : '回到下午的教室，蝉还在叫。'}</small>
    </div>
  </div>
}
