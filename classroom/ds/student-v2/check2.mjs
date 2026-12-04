import { readGlb } from '../toolcheck/raster.mjs'
const model = readGlb(process.argv[2] || './student-writing-v2.glb')
const p = model.position
let best = null
for (let i = 0; i < p.length; i += 3) {
  const x = p[i], y = p[i + 1], z = p[i + 2]
  if (Math.abs(z) < 0.18 && Math.abs(x) < 0.21 && y < 0.46) {
    if (!best || y < best.y) best = { x, y, z }
  }
}
console.log('lowest vertex in chair footprint:', JSON.stringify(best))
