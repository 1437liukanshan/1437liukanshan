// student-writing-v2.glb generator — parametric volume body, single mesh, single material,
// embedded base-colour PNG. Units: metres, +Y up, facing -Z, origin at floor under chair centre.
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

// ---------------- PNG ----------------
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function encodePng(w, h, rgba) {
  const stride = w * 4, raw = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1) }
  const chunk = (t, d) => { const head = Buffer.alloc(8); head.writeUInt32BE(d.length, 0); head.write(t, 4, 'ascii'); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t, 'ascii'), d])), 0); return Buffer.concat([head, d, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

// ---------------- vec ----------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

// ---------------- mesh accumulator ----------------
class Mesh {
  constructor() { this.p = []; this.n = []; this.t = [] }
  tri(a, b, c) {
    const p = this.p
    const v0 = sub(p, b * 0) // placeholder, replaced below
    return 0
  }
}
// A geometry buffer we push triangles into, computing smooth normals per ring.
function Geometry() {
  const pos = [], nrm = [], uv = [], idx = []
  const vert = (p, n, u, v) => { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); uv.push(u, v); return pos.length / 3 - 1 }
  const face = (a, b, c, n0, n1, n2) => {
    // orient so normal is outward (matches averaged vertex normals)
    const pa = pos.slice(a * 3, a * 3 + 3), pb = pos.slice(b * 3, b * 3 + 3), pc = pos.slice(c * 3, c * 3 + 3)
    const fn = norm(cross(sub(pb, pa), sub(pc, pa)))
    const vn = norm([n0[0] + n1[0] + n2[0], n0[1] + n1[1] + n2[1], n0[2] + n1[2] + n2[2]])
    if (dot(fn, vn) < 0) idx.push(a, c, b); else idx.push(a, b, c)
  }
  return { pos, nrm, uv, idx, vert, face }
}

// Parallel-transport frames along a polyline.
function frames(pts) {
  const n = pts.length, T = []
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]
    T.push(norm(sub(b, a)))
  }
  const pick = t => norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const Ns = [], Bs = []
  let N = pick(T[0])
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const axis = cross(T[i - 1], T[i]), sin = Math.hypot(...axis)
      if (sin > 1e-6) { // rotate previous normal into new tangent plane
        const angle = Math.atan2(sin, dot(T[i - 1], T[i]))
        const k = norm(axis), c = Math.cos(angle), s = Math.sin(angle)
        N = norm(add(add(mul(N, c), mul(cross(k, N), s)), mul(k, dot(k, N) * (1 - c))))
      }
    }
    N = norm(sub(N, mul(T[i], dot(N, T[i]))))
    Ns.push(N)
    Bs.push(norm(cross(T[i], N)))
  }
  return { T, Ns, Bs }
}

// Sweep a closed tube through a polyline with elliptical cross-sections (rx, rz) per point.
// Returns a Geometry; UV: u around (0..1), v along (0..1). Caps both ends.
function sweep(pts, rx, rz, seg = 16) {
  const g = Geometry()
  const { Ns, Bs } = frames(pts)
  const n = pts.length
  const lens = [0]
  for (let i = 1; i < n; i++) lens.push(lens[i - 1] + Math.hypot(...sub(pts[i], pts[i - 1])))
  const total = lens[n - 1] || 1
  const ringStart = []
  for (let i = 0; i < n; i++) {
    const v = lens[i] / total
    ringStart.push(g.pos.length / 3)
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      const r = [Ns[i][0] * ca * rx[i] + Bs[i][0] * sa * rz[i], Ns[i][1] * ca * rx[i] + Bs[i][1] * sa * rz[i], Ns[i][2] * ca * rx[i] + Bs[i][2] * sa * rz[i]]
      const nn = norm([Ns[i][0] * ca / rx[i] + Bs[i][0] * sa / rz[i], Ns[i][1] * ca / rx[i] + Bs[i][1] * sa / rz[i], Ns[i][2] * ca / rx[i] + Bs[i][2] * sa / rz[i]])
      g.vert(add(pts[i], r), nn, j / seg, v)
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a0 = ringStart[i], a1 = ringStart[i + 1]
    for (let j = 0; j < seg; j++) {
      const p0 = a0 + j, p1 = a1 + j, p2 = a1 + j + 1, p3 = a0 + j + 1
      g.face(p0, p1, p2, g.nrm.slice(p0 * 3, p0 * 3 + 3), g.nrm.slice(p1 * 3, p1 * 3 + 3), g.nrm.slice(p2 * 3, p2 * 3 + 3))
      g.face(p0, p2, p3, g.nrm.slice(p0 * 3, p0 * 3 + 3), g.nrm.slice(p2 * 3, p2 * 3 + 3), g.nrm.slice(p3 * 3, p3 * 3 + 3))
    }
  }
  // caps
  for (const [end, ci, dir] of [[0, 0, -1], [n - 1, n - 1, 1]]) {
    const c = g.vert(pts[ci], mul(Tlocal(pts, ci), dir), 0.5, lens[ci] / total)
    for (let j = 0; j < seg; j++) {
      const a = ringStart[ci] + j, b = ringStart[ci] + j + 1
      g.face(c, end === 0 ? b : a, end === 0 ? a : b, g.nrm.slice(c * 3, c * 3 + 3), g.nrm.slice(a * 3, a * 3 + 3), g.nrm.slice(b * 3, b * 3 + 3))
    }
  }
  return g
}
function Tlocal(pts, i) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; return norm(sub(b, a)) }

// Ellipsoid (UV sphere). Front = -Z at u=0. v: 0 top .. 1 bottom.
function ellipsoid(center, rx, ry, rz, seg = 20, ring = 12) {
  const g = Geometry()
  const [cx, cy, cz] = center
  for (let j = 0; j <= ring; j++) {
    const th = (j / ring) * Math.PI, sth = Math.sin(th), cth = Math.cos(th)
    for (let i = 0; i <= seg; i++) {
      const ph = (i / seg) * Math.PI * 2, sph = Math.sin(ph), cph = Math.cos(ph)
      const p = [cx + rx * sth * sph, cy + ry * cth, cz - rz * sth * cph]
      const nn = norm([sth * sph / rx, cth / ry, -sth * cph / rz])
      g.vert(p, nn, i / seg, j / ring)
    }
  }
  for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + seg + 1
    g.face(a, b, a + 1, g.nrm.slice(a * 3, a * 3 + 3), g.nrm.slice(b * 3, b * 3 + 3), g.nrm.slice((a + 1) * 3, (a + 1) * 3 + 3))
    g.face(a + 1, b, b + 1, g.nrm.slice((a + 1) * 3, (a + 1) * 3 + 3), g.nrm.slice(b * 3, b * 3 + 3), g.nrm.slice((b + 1) * 3, (b + 1) * 3 + 3))
  }
  return g
}

// ---------------- body construction ----------------
function buildBody() {
  const parts = [] // {geo, region}
  const add = (geo, region) => parts.push({ geo, region })

  // Skeleton (metres). Facing -Z. +X = student's right.
  // Torso spine (hip -> chest -> neck base), pitched forward ~15 deg.
  const spine = [
    [0, 0.475, 0.05],
    [0, 0.55, 0.05],
    [0, 0.62, 0.02],
    [0, 0.70, -0.03],
    [0, 0.775, -0.07],
    [0, 0.84, -0.10]
  ]
  const torsoRx = [0.145, 0.15, 0.155, 0.16, 0.165, 0.17]
  const torsoRz = [0.105, 0.11, 0.115, 0.12, 0.124, 0.128]
  add(sweep(spine, torsoRx, torsoRz, 64), 'torso')

  // Deltoid shoulder caps (round the shoulder where arms attach)
  add(ellipsoid([-0.155, 0.845, -0.098], 0.065, 0.058, 0.06, 32, 16), 'sleeve')
  add(ellipsoid([0.155, 0.845, -0.098], 0.065, 0.058, 0.06, 32, 16), 'sleeve')

  // Arms: one continuous bent tube shoulder -> elbow -> wrist (per side).
  const armR = [0.05, 0.048, 0.042, 0.032] // taper
  const left = -1, right = 1
  for (const s of [left, right]) {
    const sh = [s * 0.155, 0.845, -0.095]
    const el = [s * 0.235, 0.70, -0.105]
    const wrm = [s * 0.155, 0.80, -0.185]
    const wr = [s * 0.095, 0.805, -0.27]
    add(sweep([sh, el, wrm, wr], armR, armR, 32), 'sleeve')
    // hand (skin), resting flat
    add(ellipsoid([s * 0.09, 0.815, -0.315], 0.035, 0.02, 0.052, 20, 10), 'handskin')
  }
  // pen in right hand (s=+1)
  add(sweep([[0.085, 0.81, -0.31], [0.055, 0.79, -0.40]], [0.006, 0.006], [0.006, 0.006], 8), 'pen')

  // Neck
  add(sweep([[0, 0.855, -0.10], [0, 0.925, -0.125]], [0.045, 0.05], [0.05, 0.055], 24), 'neck')
  // Collar (cream band around neck base)
  add(sweep([[0, 0.845, -0.095], [0, 0.885, -0.115]], [0.075, 0.075], [0.075, 0.075], 32), 'cream')

  // Head (skin ellipsoid) + hair shell. Hair shifted up/back so the face stays skin.
  add(ellipsoid([0, 1.095, -0.155], 0.098, 0.115, 0.102, 64, 32), 'skin')
  add(ellipsoid([0, 1.115, -0.125], 0.112, 0.125, 0.115, 64, 32), 'hair')

  // Legs: hip -> knee -> ankle, then foot.
  const legR = [0.065, 0.06, 0.052, 0.04]
  for (const s of [left, right]) {
    const hip = [s * 0.085, 0.52, 0.06]
    const knee = [s * 0.085, 0.53, -0.24]
    const ankle = [s * 0.085, 0.135, -0.36]
    add(sweep([hip, knee, ankle], legR, legR, 24), 'trouser')
    // foot (shoe), forward under the desk
    add(sweep([[s * 0.085, 0.135, -0.36], [s * 0.085, 0.06, -0.46]], [0.05, 0.04], [0.05, 0.04], 16), 'shoe')
    add(sweep([[s * 0.085, 0.075, -0.455], [s * 0.085, 0.055, -0.52]], [0.028, 0.024], [0.028, 0.024], 14), 'shoe')
  }

  return parts
}

// ---------------- atlas ----------------
const ATLAS = 1024
// Region rectangles (x0, y0, w, h) in atlas pixels (y down).
const REGIONS = {
  navy:   [0, 0, 256, 256],
  cream:  [256, 0, 256, 256],
  skin:   [512, 0, 256, 256],
  hair:   [0, 256, 256, 256],
  trouser:[256, 256, 256, 256],
  shoe:   [512, 256, 256, 256],
  pen:    [0, 512, 256, 256],
  skin2:  [768, 512, 256, 256],  // clean skin (hands, neck) — no face features
  torso:  [256, 512, 512, 512],  // band for torso colour-block (u: around, v: height)
  sleeve: [768, 0, 256, 512]     // band for sleeve (u around, v along) — navy with cream cuff
}
function noise(n) { // deterministic pseudo-noise
  let s = n * 12.9898; return (Math.sin(s) * 43758.5453) % 1
}
function putRect(px, region, rgb, jitter = 0) {
  const [x0, y0, w, h] = region
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const o = (y * ATLAS + x) * 4
    const j = jitter ? (noise(x * 7 + y * 131) - 0.5) * jitter : 0
    px[o] = Math.max(0, Math.min(255, rgb[0] + j))
    px[o + 1] = Math.max(0, Math.min(255, rgb[1] + j))
    px[o + 2] = Math.max(0, Math.min(255, rgb[2] + j))
    px[o + 3] = 255
  }
}
function weave(px, region, rgb, jitter = 6, stripe = 0) {
  const [x0, y0, w, h] = region
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const o = (y * ATLAS + x) * 4
    const j = (noise(x * 3.1 + y * 9.7) - 0.5) * jitter + (stripe && Math.sin(x * stripe * 6.283) * 2)
    px[o] = Math.max(0, Math.min(255, rgb[0] + j))
    px[o + 1] = Math.max(0, Math.min(255, rgb[1] + j))
    px[o + 2] = Math.max(0, Math.min(255, rgb[2] + j))
    px[o + 3] = 255
  }
}
function paintAtlas() {
  const px = new Uint8Array(ATLAS * ATLAS * 4)
  // solid regions
  weave(px, REGIONS.navy, [48, 48, 80], 5)
  weave(px, REGIONS.cream, [224, 208, 192], 5)
  weave(px, REGIONS.skin, [242, 198, 162], 4)
  weave(px, REGIONS.skin2, [242, 198, 162], 4)
  weave(px, REGIONS.hair, [22, 24, 42], 5)
  weave(px, REGIONS.trouser, [40, 42, 70], 5)
  weave(px, REGIONS.shoe, [30, 32, 40], 4)
  putRect(px, REGIONS.pen, [24, 26, 34])

  // torso colour-block band: cream front/back, navy sides (classic tracksuit)
  const [tx0, ty0, tw, th] = REGIONS.torso
  for (let y = ty0; y < ty0 + th; y++) for (let x = tx0; x < tx0 + tw; x++) {
    const u = (x - tx0) / tw // 0 front -> 0.5 back -> 1 front
    const isNavy = (u > 0.12 && u < 0.38) || (u > 0.62 && u < 0.88) // side panels
    const base = isNavy ? [48, 48, 80] : [224, 208, 192]
    const v = (y - ty0) / th
    const o = (y * ATLAS + x) * 4
    const j = (noise(x * 3.1 + y * 9.7) - 0.5) * 5
    px[o] = Math.max(0, Math.min(255, base[0] + j))
    px[o + 1] = Math.max(0, Math.min(255, base[1] + j))
    px[o + 2] = Math.max(0, Math.min(255, base[2] + j))
    px[o + 3] = 255
  }

  // sleeve band: navy along the arm, cream cuff at the wrist end (v ~ 0.85..1)
  const [sx0, sy0, sw, sh] = REGIONS.sleeve
  for (let y = sy0; y < sy0 + sh; y++) for (let x = sx0; x < sx0 + sw; x++) {
    const v = (y - sy0) / sh
    const base = v > 0.82 ? [224, 208, 192] : [48, 48, 80]
    const o = (y * ATLAS + x) * 4
    const j = (noise(x * 3.1 + y * 9.7) - 0.5) * 5
    px[o] = Math.max(0, Math.min(255, base[0] + j))
    px[o + 1] = Math.max(0, Math.min(255, base[1] + j))
    px[o + 2] = Math.max(0, Math.min(255, base[2] + j))
    px[o + 3] = 255
  }

  // face features on the skin region (front of head maps near u=0, v~0.45..0.65)
  paintFace(px)
  return px
}
function paintFace(px) {
  // Head front maps to u=0 (left edge of the skin tile) and u=1 (right edge, wrapping).
  const [x0, y0, w, h] = REGIONS.skin
  const eyeY = y0 + Math.round(h * 0.50)
  const mouthY = y0 + Math.round(h * 0.66)
  const paintEye = (cx, cy) => {
    for (let y = -7; y <= 7; y++) for (let x = -11; x <= 11; x++) {
      if (x * x / 121 + y * y / 49 > 1) continue
      let ox = Math.round(cx + x), oy = Math.round(cy + y)
      ox = (ox % ATLAS + ATLAS) % ATLAS // wrap horizontally (u wraps around the head)
      if (oy < 0 || oy >= ATLAS) continue
      const o = (oy * ATLAS + ox) * 4
      px[o] = 36; px[o + 1] = 40; px[o + 2] = 58; px[o + 3] = 255
    }
    // small highlight
    for (let y = -3; y <= 3; y++) for (let x = -5; x <= -1; x++) {
      let ox = Math.round(cx + x - 4), oy = Math.round(cy + y - 3)
      ox = (ox % ATLAS + ATLAS) % ATLAS
      if (oy < 0 || oy >= ATLAS) continue
      const o = (oy * ATLAS + ox) * 4
      px[o] = 235; px[o + 1] = 235; px[o + 2] = 240; px[o + 3] = 255
    }
  }
  // eyes straddle the front centre (u=0): left eye near u=0.94, right eye near u=0.06
  paintEye(x0 + Math.round(w * 0.06), eyeY)
  paintEye(x0 + Math.round(w * 0.94), eyeY)
  // mouth, centred on u=0
  for (let x = -7; x <= 7; x++) {
    const ox = (x0 + Math.round(w * 0.5) + x + ATLAS) % ATLAS
    const oy = mouthY
    const o = (oy * ATLAS + ox) * 4
    px[o] = 168; px[o + 1] = 112; px[o + 2] = 104; px[o + 3] = 255
  }
}

// ---------------- GLB writer ----------------
function writeGlb(name, posArr, nrmArr, uvArr, idxArr, texPx, texW, texH) {
  const chunks = [], views = []
  let offset = 0
  const addView = buf => {
    const pad = (4 - (offset % 4)) % 4
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad }
    const v = { buffer: 0, byteOffset: offset, byteLength: buf.length }
    chunks.push(buf); offset += buf.length; views.push(v); return views.length - 1
  }
  const acc = []
  const f32 = a => addView(Buffer.from(new Float32Array(a).buffer))
  const minMax = (a, stride, comp) => { let mn = Infinity, mx = -Infinity; for (let i = comp; i < a.length; i += stride) { mn = Math.min(mn, a[i]); mx = Math.max(mx, a[i]) } return [mn, mx] }
  const pv = f32(posArr), nv = f32(nrmArr), tv = f32(uvArr), iv = addView(Buffer.from(new Uint32Array(idxArr).buffer))
  acc.push({ bufferView: pv, componentType: 5126, count: posArr.length / 3, type: 'VEC3', min: minMax(posArr, 3, 0).concat([0]), max: [minMax(posArr, 3, 0)[1], 0, 0] })
  // fix POSITION min/max properly
  acc[acc.length - 1].min = [minMax(posArr, 3, 0)[0], minMax(posArr, 3, 1)[0], minMax(posArr, 3, 2)[0]]
  acc[acc.length - 1].max = [minMax(posArr, 3, 0)[1], minMax(posArr, 3, 1)[1], minMax(posArr, 3, 2)[1]]
  acc.push({ bufferView: nv, componentType: 5126, count: nrmArr.length / 3, type: 'VEC3' })
  acc.push({ bufferView: tv, componentType: 5126, count: uvArr.length / 2, type: 'VEC2' })
  acc.push({ bufferView: iv, componentType: 5125, count: idxArr.length, type: 'SCALAR' })
  const imgView = addView(encodePng(texW, texH, texPx))
  const json = {
    asset: { version: '2.0', generator: 'classroom parametric student v2' },
    bufferViews: views, accessors: acc,
    images: [{ bufferView: imgView, mimeType: 'image/png' }],
    textures: [{ source: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.94 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    nodes: [{ name, mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0
  }
  let bin = Buffer.concat(chunks); if (bin.length % 4) bin = Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))])
  json.buffers = [{ byteLength: bin.length }]
  let js = Buffer.from(JSON.stringify(json)); if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)])
  const header = Buffer.alloc(12); header.write('glTF', 0, 'ascii'); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8)
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4, 'ascii')
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4, 'ascii')
  return Buffer.concat([header, jh, js, bh, bin])
}

function remapUV(parts, out) {
  // remap per-part UV (u,v in [0,1]) into its atlas region and concatenate geometry
  for (const { geo, region } of parts) {
    const r = region === 'torso' ? REGIONS.torso
      : region === 'sleeve' ? REGIONS.sleeve
      : region === 'cream' ? REGIONS.cream
      : region === 'skin' ? REGIONS.skin
      : region === 'handskin' || region === 'neck' ? REGIONS.skin2
      : region === 'hair' ? REGIONS.hair
      : region === 'trouser' ? REGIONS.trouser
      : region === 'shoe' ? REGIONS.shoe
      : REGIONS[region] || REGIONS.navy
    const [rx, ry, rw, rh] = r
    const base = out.pos.length / 3
    for (let i = 0; i < geo.pos.length; i += 3) {
      out.pos.push(geo.pos[i], geo.pos[i + 1], geo.pos[i + 2])
      out.nrm.push(geo.nrm[i], geo.nrm[i + 1], geo.nrm[i + 2])
      const u = geo.uv[(i / 3) * 2], v = geo.uv[(i / 3) * 2 + 1]
      out.uv.push((rx + Math.min(0.999, Math.max(0.001, u)) * rw) / ATLAS, (ry + Math.min(0.999, Math.max(0.001, v)) * rh) / ATLAS)
    }
    for (const id of geo.idx) out.idx.push(base + id)
  }
}

// ---------------- main ----------------
const parts = buildBody()
const out = { pos: [], nrm: [], uv: [], idx: [] }
remapUV(parts, out)
const atlas = paintAtlas()
const glb = writeGlb('student-writing-v2', out.pos, out.nrm, out.uv, out.idx, atlas, ATLAS, ATLAS)
// When placed at <project>/art-source/people/, write straight into the assets folder;
// an explicit argv[2] overrides the destination for development.
const selfDir = new URL('.', import.meta.url)
const projectRoot = new URL('../../', selfDir)
const dest = process.argv[2] || new URL('src/assets/people/student-writing-v2.glb', projectRoot)
writeFileSync(dest, glb)
console.log('wrote', dest)
console.log('vertices', out.pos.length / 3, 'triangles', out.idx.length / 3)
const ys = out.pos.filter((_, i) => i % 3 === 1)
console.log('height range', Math.min(...ys).toFixed(3), '->', Math.max(...ys).toFixed(3))
