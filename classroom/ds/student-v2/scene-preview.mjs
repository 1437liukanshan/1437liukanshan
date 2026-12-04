import { readGlb } from '../toolcheck/raster.mjs'
import { renderScene } from './render2.mjs'
import { writeFileSync } from 'node:fs'

const model = readGlb(process.argv[2] || './student-writing-v2.glb')
const student = { p: model.position, n: model.normal, uv: model.uv, idx: model.index, texture: model.texture }

const furn = [
  { ...(boxF(0, 0.745, -0.42, 0.68, 0.03, 0.46)), color: [0.62, 0.46, 0.30] },  // desk top
  { ...(boxF(-0.273, 0.36, -0.42, 0.03, 0.72, 0.40)), color: [0.40, 0.43, 0.42] },
  { ...(boxF(0.273, 0.36, -0.42, 0.03, 0.72, 0.40)), color: [0.40, 0.43, 0.42] },
  { ...(boxF(0, 0.443, 0, 0.406, 0.028, 0.355)), color: [0.56, 0.42, 0.28] },  // chair seat
  { ...(boxF(0, 0.755, 0.173, 0.405, 0.165, 0.023)), color: [0.56, 0.42, 0.28] } // chair back
]
const floor = { ...(boxF(0, -0.005, 0, 6, 0.01, 6)), color: [0.42, 0.43, 0.40] }

function boxF(cx, cy, cz, sx, sy, sz) {
  const p = [], n = [], uv = [], idx = []
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  const faces = [
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]]
  ]
  for (const [a, b, c, d, nn] of faces) { const base = p.length / 3; for (const v of [a, b, c, d]) { p.push(...v); n.push(...nn); uv.push(0, 0) } idx.push(base, base + 1, base + 2, base, base + 2, base + 3) }
  return { p, n, uv, idx }
}

const objs = [floor, ...furn, student]
const views = {
  front: { eye: [0, 1.12, -1.95], aim: [0, 0.98, -0.2], fov: 36 },
  side: { eye: [2.0, 1.05, -0.1], aim: [0, 0.95, -0.15], fov: 34 },
  back: { eye: [0, 1.15, 1.95], aim: [0, 0.95, -0.1], fov: 36 },
  rear45: { eye: [1.5, 1.52, 1.75], aim: [-0.05, 0.92, -0.3], fov: 36 }
}
for (const [name, v] of Object.entries(views)) {
  const png = renderScene(objs, { ...v, width: 900, height: 900 })
  writeFileSync(`./student-${name}.png`, png)
  console.log('rendered', name)
}
