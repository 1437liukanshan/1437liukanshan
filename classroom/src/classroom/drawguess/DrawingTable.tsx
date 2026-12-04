// 课桌上的草稿纸：把创作者录下的笔迹按原始顺序逐笔重播。
// 纸张与五子棋草稿纸同一位置、同一种纸面风格，镜头同样从坐姿前倾靠近桌面。
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CanvasTexture, PerspectiveCamera, SRGBColorSpace, Vector3 } from 'three'
import { seating, seatPosition } from '../seating'
import { views } from '../layout'
import type { DrawQuestion } from './bank'
import { drawnSegments, planReplay, type ReplayPlan, type ReplaySegment } from './replay'

const PX = 1024
const PY = Math.round(PX / 1.6)          // 640，与创作者画布同为 8:5
const PAGE_WIDTH = .28
const PAGE_DEPTH = PAGE_WIDTH / 1.6
const INK_WIDTH = .0055 * PX             // 与创作者页面的固定笔宽一致
const INK = '#1b1b20'
const INTRO_MS = 1400                    // 坐下后停留，让刘看山转身看向玩家
const LEAN_MS = 800                      // 镜头压到草稿纸的时间

const seat = seatPosition(seating.user.row, seating.user.column)
const emptyPlan: ReplayPlan = { strokes: [], segments: [], durationMs: 0, scale: 1 }

function paintPaper(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, PX, PY)
  ctx.fillStyle = '#f7f3e7'
  ctx.fillRect(0, 0, PX, PY)
  // 浅蓝方格，和大字本一样的草稿纸。
  ctx.strokeStyle = '#dce2e3'
  ctx.lineWidth = 1.4
  for (let x = 0; x <= PX; x += 32) {
    ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, PY); ctx.stroke()
  }
  for (let y = 0; y <= PY; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(PX, y + .5); ctx.stroke()
  }
  // 红色页边线
  ctx.strokeStyle = '#dfb6ae'
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(46, 0); ctx.lineTo(46, PY); ctx.stroke()
}

function paintSegment(ctx: CanvasRenderingContext2D, segment: ReplaySegment) {
  ctx.strokeStyle = INK
  ctx.fillStyle = INK
  ctx.lineWidth = INK_WIDTH
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (segment.x1 === segment.x2 && segment.y1 === segment.y2) {
    // 单点笔迹画成一个小墨点。
    ctx.beginPath()
    ctx.arc(segment.x1 * PX, segment.y1 * PY, INK_WIDTH / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.beginPath()
  ctx.moveTo(segment.x1 * PX, segment.y1 * PY)
  ctx.lineTo(segment.x2 * PX, segment.y2 * PY)
  ctx.stroke()
}

export function DrawingTable({ question, replay, onDrawn }: {
  question: DrawQuestion | null
  replay: number
  onDrawn?: () => void
}) {
  const { camera, invalidate, size } = useThree()
  const paper = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = PX
    canvas.height = PY
    const ctx = canvas.getContext('2d')!
    paintPaper(ctx)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 8
    return { canvas, ctx, texture }
  }, [])
  useEffect(() => () => paper.texture.dispose(), [paper])

  const planRef = useRef<ReplayPlan>(emptyPlan)
  const drawnRef = useRef(0)
  const playStart = useRef(0)
  const finished = useRef(false)
  const startedAt = useRef(performance.now())
  const drawnCallback = useRef(onDrawn)
  drawnCallback.current = onDrawn

  // 换题或重播：清空纸面，重新计算播放时间线，从头开始。
  useLayoutEffect(() => {
    paintPaper(paper.ctx)
    planRef.current = question ? planReplay(question.strokes) : emptyPlan
    drawnRef.current = 0
    // 刚进入时等镜头从座位压到桌面再开始落笔；换题与重播立即开始。
    playStart.current = Math.max(performance.now(), startedAt.current + INTRO_MS + LEAN_MS)
    finished.current = false
    paper.texture.needsUpdate = true
    invalidate()
  }, [question?.id, replay, paper, invalidate])

  // 进入时先坐在座位上停一拍：让刘看山转过来看向玩家，再把镜头压到草稿纸上。
  const portrait = size.width < size.height
  const endFov = portrait ? 74 : 38
  const endEye = useMemo(() => portrait
    ? new Vector3().fromArray(views.seated.eye)
    : new Vector3(seat.x, 1.12, views.seated.eye[2] - .16), [portrait])
  const endAim = useMemo(() => new Vector3(seat.x, .785, seat.z + .005), [])
  const eye = useMemo(() => new Vector3(), [])
  const aim = useMemo(() => new Vector3(), [])

  useFrame(() => {
    const now = performance.now()

    // 镜头：先在坐姿停留 INTRO_MS（刘看山转身），再用 LEAN_MS 靠近桌面。
    const lean = Math.min(1, Math.max(0, (now - startedAt.current - INTRO_MS) / LEAN_MS))
    const eased = lean * lean * (3 - 2 * lean)
    const lens = camera as PerspectiveCamera
    eye.fromArray(views.seated.eye).lerp(endEye, eased)
    lens.position.copy(eye)
    aim.fromArray(views.seated.aim).lerp(endAim, eased)
    lens.lookAt(aim)
    lens.fov = views.seated.fov + (endFov - views.seated.fov) * eased
    lens.updateProjectionMatrix()

    // 笔迹：只把已经"画到"的线段追加到纸上。
    if (!finished.current) {
      const plan = planRef.current
      const elapsed = now - playStart.current
      const count = drawnSegments(plan, elapsed)
      if (count > drawnRef.current) {
        for (let index = drawnRef.current; index < count; index++) {
          paintSegment(paper.ctx, plan.segments[index])
        }
        drawnRef.current = count
        paper.texture.needsUpdate = true
      }
      if (elapsed >= plan.durationMs) {
        finished.current = true
        drawnCallback.current?.()
      }
    }

    if (lean < 1 || !finished.current) invalidate()
  })

  return <group position={[seat.x, seating.deskHeight + .004, seat.z + .005]} rotation-x={-Math.PI / 2}>
    <mesh name="draft-drawguess" receiveShadow>
      <planeGeometry args={[PAGE_WIDTH, PAGE_DEPTH]} />
      <meshStandardMaterial map={paper.texture} roughness={.98} />
    </mesh>
  </group>
}
