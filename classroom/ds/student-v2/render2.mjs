// Scene renderer: textured student mesh + flat-coloured furniture proxies + floor.
import { encodePng } from '../toolcheck/raster.mjs'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

// axis-aligned box as triangles with per-face normals
function box(cx, cy, cz, sx, sy, sz) {
  const p = [], n = [], uv = [], idx = []
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  const faces = [
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]], // front -Z? (z1 is more negative = front) 
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]]
  ]
  for (const [a, b, c, d, nn] of faces) {
    const base = p.length / 3
    for (const v of [a, b, c, d]) { p.push(...v); n.push(...nn); uv.push(0, 0) }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return { p, n, uv, idx }
}

function furniture() {
  const objs = []
  // desk top (0.68 x 0.03 x 0.46), top at 0.76, centre at z=-0.42
  objs.push(box(0, 0.745, -0.42, 0.68, 0.03, 0.46))
  // desk side frames (metal) — two vertical panels
  objs.push(box(-0.273, 0.36, -0.42, 0.03, 0.72, 0.40))
  objs.push(box(0.273, 0.36, -0.42, 0.03, 0.72, 0.40))
  // chair seat (0.406 x 0.028 x 0.355) at y=0.443, centre origin
  objs.push(box(0, 0.443, 0, 0.406, 0.028, 0.355))
  // chair back (0.405 x 0.165 x 0.023) at y=0.755, z=0.173
  objs.push(box(0, 0.755, 0.173, 0.405, 0.165, 0.023))
  return objs
}

function floor() {
  const p = [], n = [], uv = [], idx = []
  const s = 3
  const c = [[-s, 0, -s], [s, 0, -s], [s, 0, s], [-s, 0, s]]
  for (const v of c) { p.push(...v); n.push(0, 1, 0); uv.push(0, 0) }
  idx.push(0, 1, 2, 0, 2, 3)
  return { p, n, uv, idx }
}

export function renderScene(objs, opts) {
  const { eye, aim, fov = 40, width = 800, height = 800, light = [0.5, 0.75, 0.35], ambient = 0.42, toon = true, bg = [0.16, 0.17, 0.2] } = opts
  const f = norm(sub(aim, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f)
  const tanHalf = Math.tan((fov * Math.PI / 180) / 2), aspect = width / height
  const zbuf = new Float32Array(width * height).fill(Infinity)
  const col = new Float32Array(width * height * 3)
  for (let i = 0; i < width * height; i++) { col[i * 3] = bg[0]; col[i * 3 + 1] = bg[1]; col[i * 3 + 2] = bg[2] }
  const L = norm(light)
  for (const obj of objs) {
    const { p, n, uv, idx } = obj, tex = obj.texture || null, flat = obj.color || null
    const triCount = idx.length / 3
    for (let t = 0; t < triCount; t++) {
      const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2]
      const P = [i0, i1, i2].map(i => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]])
      const N = [i0, i1, i2].map(i => norm([n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]))
      const T = [i0, i1, i2].map(i => [uv[i * 2], uv[i * 2 + 1]])
      const C = P.map(pp => { const d = sub(pp, eye); return [dot(d, r), dot(d, u), dot(d, f)] })
      if (C.some(c => c[2] <= 0.01)) continue
      const S = C.map(c => [width / 2 + (c[0] / (c[2] * tanHalf * aspect)) * width / 2, height / 2 - (c[1] / (c[2] * tanHalf)) * height / 2])
      const minX = Math.max(0, Math.floor(Math.min(S[0][0], S[1][0], S[2][0])))
      const maxX = Math.min(width - 1, Math.ceil(Math.max(S[0][0], S[1][0], S[2][0])))
      const minY = Math.max(0, Math.floor(Math.min(S[0][1], S[1][1], S[2][1])))
      const maxY = Math.min(height - 1, Math.ceil(Math.max(S[0][1], S[1][1], S[2][1])))
      if (minX > maxX || minY > maxY) continue
      const area = (S[1][0] - S[0][0]) * (S[2][1] - S[0][1]) - (S[2][0] - S[0][0]) * (S[1][1] - S[0][1])
      if (Math.abs(area) < 1e-9) continue
      const invZ = C.map(c => 1 / c[2])
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5
        let w0 = ((S[1][0] - px) * (S[2][1] - py) - (S[2][0] - px) * (S[1][1] - py)) / area
        let w1 = ((S[2][0] - px) * (S[0][1] - py) - (S[0][0] - px) * (S[2][1] - py)) / area
        let w2 = 1 - w0 - w1
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue
        const z = 1 / (w0 * invZ[0] + w1 * invZ[1] + w2 * invZ[2])
        const k = y * width + x
        if (z >= zbuf[k]) continue
        zbuf[k] = z
        const b0 = w0 * invZ[0] * z, b1 = w1 * invZ[1] * z, b2 = w2 * invZ[2] * z
        const nn = norm([N[0][0] * b0 + N[1][0] * b1 + N[2][0] * b2, N[0][1] * b0 + N[1][1] * b1 + N[2][1] * b2, N[0][2] * b0 + N[1][2] * b1 + N[2][2] * b2])
        let base
        if (flat) base = flat
        else {
          const tu = T[0][0] * b0 + T[1][0] * b1 + T[2][0] * b2, tv = T[0][1] * b0 + T[1][1] * b1 + T[2][1] * b2
          const X = Math.min(tex.w - 1, Math.max(0, Math.round(tu * (tex.w - 1))))
          const Y = Math.min(tex.h - 1, Math.max(0, Math.round((1 - tv) * (tex.h - 1))))
          const o = (Y * tex.w + X) * 4
          base = [tex.rgba[o] / 255, tex.rgba[o + 1] / 255, tex.rgba[o + 2] / 255]
        }
        const ndl = Math.max(0, dot(nn, L))
        const fill = 0.5 + 0.5 * Math.max(0, dot(nn, [0, 0.3, 1]))
        let kk = ambient + 0.8 * ndl + 0.15 * fill
        if (toon) kk = Math.round(Math.min(1, kk) * 3) / 3
        col[k * 3] = base[0] * kk; col[k * 3 + 1] = base[1] * kk; col[k * 3 + 2] = base[2] * kk
      }
    }
  }
  const out = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    out[i * 4] = Math.min(255, Math.max(0, Math.round(Math.pow(col[i * 3], 1 / 2.2) * 255)))
    out[i * 4 + 1] = Math.min(255, Math.max(0, Math.round(Math.pow(col[i * 3 + 1], 1 / 2.2) * 255)))
    out[i * 4 + 2] = Math.min(255, Math.max(0, Math.round(Math.pow(col[i * 3 + 2], 1 / 2.2) * 255)))
    out[i * 4 + 3] = 255
  }
  return encodePng(width, height, out)
}
