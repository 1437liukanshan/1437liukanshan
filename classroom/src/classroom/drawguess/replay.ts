// 笔迹重播：把创作时录下的笔迹压缩成一条播放时间线，再按播放进度逐段吐出。
//
// 规则
// - 保留每一笔内部的连续绘制过程和笔与笔之间的自然停顿；
// - 过长的创作停顿（换笔、思考、下一笔开始前）压缩到上限；
// - 整幅画超过目标时长时整体加速，但不超过 minScale，避免变成一闪而过；
// - 只向前追加，不一次性给出完整图像。
import type { DrawStroke } from './bank'

export type ReplayOptions = {
  maxPointGap: number      // 同一笔内相邻两点的最大间隔（毫秒）
  minStrokeGap: number     // 换笔的最小停顿
  maxStrokeGap: number     // 换笔的最大停顿（压缩后）
  targetDuration: number   // 目标总时长
  minScale: number         // 整体加速的极限
}

export const REPLAY_OPTIONS: ReplayOptions = {
  maxPointGap: 70,
  minStrokeGap: 45,
  maxStrokeGap: 620,
  targetDuration: 26000,
  minScale: 0.45
}

export type PlannedStroke = { startMs: number; points: [number, number, number][] }

export type ReplaySegment = {
  stroke: number
  x1: number
  y1: number
  x2: number
  y2: number
  endMs: number
}

export type ReplayPlan = {
  strokes: PlannedStroke[]
  segments: ReplaySegment[]
  durationMs: number
  scale: number
}

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value)

export function planReplay(strokes: DrawStroke[], options: ReplayOptions = REPLAY_OPTIONS): ReplayPlan {
  const planned: PlannedStroke[] = []
  const segments: ReplaySegment[] = []
  let previousEnd = 0

  strokes.forEach((stroke, strokeIndex) => {
    if (!stroke.points.length) return
    const gap = strokeIndex === 0 ? 0 : Math.max(0, stroke.startMs - previousEnd)
    const onset = strokeIndex === 0 ? 0 : previousEnd + clamp(gap, options.minStrokeGap, options.maxStrokeGap)

    const points: PlannedStroke['points'] = []
    let time = 0
    let rawPrevious = stroke.points[0][2]
    stroke.points.forEach((point, pointIndex) => {
      if (pointIndex === 0) {
        points.push([point[0], point[1], 0])
        return
      }
      const delta = clamp(point[2] - rawPrevious, 1, options.maxPointGap)
      time += delta
      rawPrevious = point[2]
      points.push([point[0], point[1], time])
    })

    if (points.length === 1) {
      const [x, y] = points[0]
      segments.push({ stroke: strokeIndex, x1: x, y1: y, x2: x, y2: y, endMs: onset })
    } else {
      for (let index = 1; index < points.length; index++) {
        const from = points[index - 1]
        const to = points[index]
        segments.push({
          stroke: strokeIndex,
          x1: from[0],
          y1: from[1],
          x2: to[0],
          y2: to[1],
          endMs: onset + to[2]
        })
      }
    }

    planned.push({ startMs: onset, points })
    previousEnd = onset + time
  })

  const rawDuration = previousEnd
  const scale = rawDuration > options.targetDuration
    ? Math.max(options.minScale, options.targetDuration / rawDuration)
    : 1

  if (scale !== 1) {
    for (const stroke of planned) {
      stroke.startMs *= scale
      for (const point of stroke.points) point[2] *= scale
    }
    for (const segment of segments) segment.endMs *= scale
  }

  return { strokes: planned, segments, durationMs: rawDuration * scale, scale }
}

// 播放进度已完整画出的线段数量（线段按时间递增排列，可以顺序推进）。
export function drawnSegments(plan: ReplayPlan, elapsed: number): number {
  let count = 0
  while (count < plan.segments.length && plan.segments[count].endMs <= elapsed) count++
  return count
}

export function isFinished(plan: ReplayPlan, elapsed: number): boolean {
  return elapsed >= plan.durationMs
}
