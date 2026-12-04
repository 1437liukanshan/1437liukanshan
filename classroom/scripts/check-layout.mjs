import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const server=await createServer({root,configFile:false,appType:'custom',
  // 只用 ssrLoadModule 读 TS，不需要依赖预打包；关掉扫描，避免 server.close() 与扫描竞态。
  optimizeDeps:{noDiscovery:true},
  server:{middlewareMode:true,hmr:false,watch:null}})
let layout, arrangement, students
try {
  layout=await server.ssrLoadModule('/src/classroom/layout.ts')
  arrangement=await server.ssrLoadModule('/src/classroom/seating.ts')
  students=(await server.ssrLoadModule('/src/classroom/ClassmateLooks.tsx')).students
} finally { await server.close() }
export const {room,views}=layout
export const {seats,seating,seatPosition}=arrangement

const chairKeys=students.map(s=>s.row+','+s.col)
assert.equal(chairKeys.length,9)
assert.equal(new Set(chairKeys).size,students.length)
assert.equal(new Set(students.map(s=>s.look)).size,students.length)
for(const {row,col} of students){
  assert.ok(seats.some(s=>s.row===row && s.column===col))
  assert.ok([seating.fox,seating.user].every(s=>s.row!==row || s.column!==col))
}

assert.equal(seating.rows,6)
assert.equal(seats.length,48)
assert.equal(new Set(seats.map(s=>s.x+','+s.z)).size,48)
const gaps=seating.columns.slice(1).map((x,i)=>x-seating.columns[i]-seating.deskWidth)
assert.deepEqual(gaps.map(v=>v>.10),[true,false,false,true,false,false,true])
assert.ok(gaps.every(v=>v>=0))
assert.ok(gaps[3]>.4 && Math.min(gaps[0],gaps[6])>gaps[3])
assert.ok(seating.columns[0]-seating.deskWidth/2-room.leftX>.7)
assert.ok(room.rightX-seating.columns.at(-1)-seating.deskWidth/2>.7)
assert.deepEqual([seating.fox.column,seating.fox.row,seating.user.column,seating.user.row],[1,4,1,5])
assert.equal(seatPosition(4,1).x,-3.01)
assert.ok(Math.abs(seatPosition(5,1).z-seatPosition(4,1).z-1.06)<1e-8)
let end=room.frontDoor.end
for(const [a,b] of room.corridorWindows){assert.ok(a>end && b>a);end=b}
assert.ok(room.rearDoor.start>end && room.corridorWidth>2)
console.log('48 seats, 1|3|3|1 per row; clear aisle widths:',[gaps[0],gaps[3],gaps[6]].map(v=>v.toFixed(2)).join(' / '),'m')
