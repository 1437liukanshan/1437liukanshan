import { readGlb, render } from '../toolcheck/raster.mjs'
import { writeFileSync } from 'node:fs'

const glb = process.argv[2] || './student-writing-v2.glb'
const model = readGlb(glb)
console.log('model', model.position.length / 3, 'verts', model.index.length / 3, 'tris')

const W = 720, H = 640
const views = {
  front: { eye: [0, 1.10, 2.2], aim: [0, 0.95, -0.1], fov: 35 },
  side: { eye: [2.2, 1.05, -0.05], aim: [0, 0.95, -0.1], fov: 35 },
  back: { eye: [0, 1.15, 2.4], aim: [0, 0.95, -0.1], fov: 35 },
  rear45: { eye: [1.9, 1.30, 2.3], aim: [0, 0.95, -0.1], fov: 35 }
}

// project a world point to screen y (matches raster.mjs)
function projY(p, eye, aim, fov, aspect) {
  const f = norm(sub(aim, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f)
  const d = sub(p, eye), cz = dot(d, f), cy = dot(d, u)
  const tanHalf = Math.tan((fov * Math.PI / 180) / 2)
  return H / 2 - (cy / (cz * tanHalf)) * H / 2
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

for (const [name, v] of Object.entries(views)) {
  const { png, zbuf } = render(model, { ...v, width: W, height: H })
  writeFileSync(`./shot-${name}.png`, png)
  // silhouette spans per row
  const spans = new Array(H).fill(0)
  for (let y = 0; y < H; y++) {
    let n = 0, prev = false
    for (let x = 0; x < W; x++) { const fin = zbuf[y * W + x] < 1e30; if (fin && !prev) n++; prev = fin }
    spans[y] = n
  }
  const marks = { head: [0, 1.10, -0.15], shoulder: [0, 0.845, -0.10], elbow: [0, 0.70, -0.11], forearm: [0, 0.79, -0.22], hip: [0, 0.47, 0.04] }
  const summary = {}
  for (const [k, p] of Object.entries(marks)) {
    const sy = Math.round(projY(p, v.eye, v.aim, v.fov, W / H))
    summary[k] = { sy, spans: spans[sy] ?? -1 }
  }
  console.log(name, JSON.stringify(summary))
}
