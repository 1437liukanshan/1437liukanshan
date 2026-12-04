/*
 * 画纸引擎：平板绘画、笔迹录制与重绘。
 *
 * 连续画册页（/）和同学一起出题页（/join）共用同一套规则：
 * - 画纸比例固定 8:5（PAGE_ASPECT = 1.6），与游戏端草稿纸一致，避免回放变形；
 * - 坐标归一化到 0..1，与屏幕尺寸、设备像素比无关；
 * - 每一笔按顺序记录起点、连续移动点和结束点，时间分「本笔相对本页」与「每点相对本笔」两级；
 * - 没有橡皮擦、撤销、重做，所以只保留按顺序的黑色笔迹，不做操作历史。
 */

export const PAGE_ASPECT = 1.6
export const BRUSH = 0.0055        // 固定笔宽，相对画纸宽度
export const MIN_INK = 0.012       // 判定"有效笔迹"的最短总长度（归一化单位）

const PEN_TOUCH_GUARD_MS = 1200    // 笔离开后多久内忽略触摸（手掌误触）
const PALM_WIDTH = 40              // 触点宽度超过该值（CSS 像素）视为手掌

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value)
const round4 = value => Math.round(value * 10000) / 10000
const lastOf = list => list[list.length - 1]

export function createPaper(canvas, wrap, options = {}) {
  const ctx = canvas.getContext('2d')
  const notify = typeof options.onDraw === 'function' ? options.onDraw : () => {}

  let size = { w: 1, h: 1 }
  let rect = null
  let strokes = []          // [{ startMs, points:[[x,y,t],...] }]
  let live = null           // 正在绘制的笔
  let activeId = null       // 当前绘制的 pointerId
  let penDown = false
  let lastPenAt = 0
  let pageOrigin = null     // 当前页的时间原点（performance.now 基准）
  let strokeAbs = 0         // 当前笔起始的绝对时间

  /* ---------- 画面 ---------- */

  function brushPx() {
    return Math.max(1.2, BRUSH * size.w)
  }

  function clearCanvas() {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size.w, size.h)
  }

  function paintStroke(points, widthPx) {
    if (!points.length) return
    ctx.strokeStyle = '#141414'
    ctx.fillStyle = '#141414'
    ctx.lineWidth = widthPx
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (points.length === 1) {
      ctx.beginPath()
      ctx.arc(points[0][0] * size.w, points[0][1] * size.h, widthPx / 2, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    ctx.beginPath()
    ctx.moveTo(points[0][0] * size.w, points[0][1] * size.h)
    for (let index = 1; index < points.length; index++) {
      ctx.lineTo(points[index][0] * size.w, points[index][1] * size.h)
    }
    ctx.stroke()
  }

  function paintSegment(from, to, widthPx) {
    ctx.strokeStyle = '#141414'
    ctx.lineWidth = widthPx
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(from[0] * size.w, from[1] * size.h)
    ctx.lineTo(to[0] * size.w, to[1] * size.h)
    ctx.stroke()
  }

  function repaint() {
    clearCanvas()
    const widthPx = brushPx()
    for (const stroke of strokes) paintStroke(stroke.points, widthPx)
    if (live) paintStroke(live.points, widthPx)
  }

  // 画纸尺寸跟着容器走：始终保持 8:5，并按设备像素比放大画布。
  function layout() {
    const box = wrap.getBoundingClientRect()
    const width = Math.max(1, Math.min(box.width, box.height * PAGE_ASPECT))
    const height = width / PAGE_ASPECT
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const backingWidth = Math.round(width * dpr)
    const backingHeight = Math.round(height * dpr)
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth
      canvas.height = backingHeight
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    size.w = width
    size.h = height
    rect = canvas.getBoundingClientRect()
    repaint()
  }

  /* ---------- 录制 ---------- */

  function inkLength() {
    let total = 0
    const all = live ? strokes.concat([live]) : strokes
    for (const stroke of all) {
      const points = stroke.points
      for (let index = 1; index < points.length; index++) {
        total += Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1])
      }
    }
    return total
  }

  function hasInk() {
    return strokes.length > 0 && inkLength() > MIN_INK
  }

  function ensureOrigin(now) {
    if (pageOrigin !== null) return
    if (!strokes.length) { pageOrigin = now; return }
    const last = lastOf(strokes)
    const end = last.startMs + (lastOf(last.points)[2] || 0)
    pageOrigin = now - end          // 载入旧页后继续画时，新笔紧接在最后一笔之后
  }

  function toPage(event) {
    const box = rect || canvas.getBoundingClientRect()
    return {
      x: clamp((event.clientX - box.left) / box.width, 0, 1),
      y: clamp((event.clientY - box.top) / box.height, 0, 1)
    }
  }

  function startStroke(event) {
    const point = toPage(event)
    const now = performance.now()
    ensureOrigin(now)
    strokeAbs = now
    activeId = event.pointerId
    live = { startMs: Math.max(0, Math.round(now - pageOrigin)), points: [[round4(point.x), round4(point.y), 0]] }
    ctx.fillStyle = '#141414'
    ctx.beginPath()
    ctx.arc(point.x * size.w, point.y * size.h, brushPx() / 2, 0, Math.PI * 2)
    ctx.fill()
  }

  function extendStroke(event) {
    const batched = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : null
    const list = batched && batched.length ? batched : [event]
    const widthPx = brushPx()
    for (const item of list) {
      const point = toPage(item)
      const previous = lastOf(live.points)
      if (Math.abs(point.x - previous[0]) * size.w < 0.7 && Math.abs(point.y - previous[1]) * size.h < 0.7) continue
      const t = Math.max(0, Math.round(performance.now() - strokeAbs))
      const next = [round4(point.x), round4(point.y), t]
      live.points.push(next)
      paintSegment(previous, next, widthPx)
    }
  }

  function endStroke() {
    if (live) {
      strokes.push(live)
      live = null
    }
    activeId = null
  }

  /* ---------- 指针事件 ---------- */

  function onPointerDown(event) {
    if (event.pointerType === 'pen') { penDown = true; lastPenAt = performance.now() }
    else if (event.pointerType === 'touch') {
      if (penDown || performance.now() - lastPenAt < PEN_TOUCH_GUARD_MS) return   // 笔在写，手掌
      if (event.width > PALM_WIDTH) return                                       // 接触面过大，按手掌处理
    }
    if (activeId !== null || !event.isPrimary) return
    event.preventDefault()
    try { canvas.setPointerCapture(event.pointerId) } catch { /* Safari 旧版本 */ }
    startStroke(event)
    notify()
  }

  function onPointerMove(event) {
    if (event.pointerId !== activeId || !live) return
    event.preventDefault()
    extendStroke(event)
    notify()
  }

  function onPointerUp(event) {
    if (event.pointerType === 'pen') { penDown = false; lastPenAt = performance.now() }
    if (event.pointerId !== activeId) return
    endStroke()
    notify()
  }

  function onContextMenu(event) { event.preventDefault() }
  function onDragStart(event) { event.preventDefault() }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('lostpointercapture', onPointerUp)
  canvas.addEventListener('contextmenu', onContextMenu)
  canvas.addEventListener('dragstart', onDragStart)

  /* ---------- 对外接口 ---------- */

  return {
    layout,
    repaint,
    // 清空当前画纸与录制数据（换页、换题或误触确认后使用）。
    reset() {
      strokes = []
      live = null
      activeId = null
      pageOrigin = null
      repaint()
    },
    // 载入已保存的笔迹（返回上一页、修改已有题目时使用）。
    load(next) {
      strokes = Array.isArray(next) ? next : []
      live = null
      activeId = null
      pageOrigin = null
      repaint()
    },
    strokes() { return strokes },
    hasInk,
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('lostpointercapture', onPointerUp)
      canvas.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('dragstart', onDragStart)
    }
  }
}
