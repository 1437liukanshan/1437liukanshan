import { readGlb } from '../toolcheck/raster.mjs'
const model = readGlb(process.argv[2] || './student-writing-v2.glb')
const p = model.position
let minYDesk = Infinity, minYChair = Infinity, minYAll = Infinity, maxY = -Infinity
let deskCount = 0
for (let i = 0; i < p.length; i += 3) {
  const x = p[i], y = p[i + 1], z = p[i + 2]
  minYAll = Math.min(minYAll, y); maxY = Math.max(maxY, y)
  // over the desk footprint (top y=0.76, z in [-0.65,-0.19], |x|<0.34)
  if (z > -0.65 && z < -0.19 && Math.abs(x) < 0.34) { minYDesk = Math.min(minYDesk, y); deskCount++ }
  // over the chair seat (y=0.457, |z|<0.18, |x|<0.21)
  if (Math.abs(z) < 0.18 && Math.abs(x) < 0.21) minYChair = Math.min(minYChair, y)
}
console.log('min y over desk', minYDesk.toFixed(3), '(desk top 0.760)', deskCount, 'verts')
console.log('min y over chair seat', minYChair.toFixed(3), '(seat top 0.457)')
console.log('overall y range', minYAll.toFixed(3), '->', maxY.toFixed(3), '(head top target ~1.19-1.24)')
