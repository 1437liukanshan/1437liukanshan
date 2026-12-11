import { mkdir,writeFile } from 'node:fs/promises'
import { room,seats,seating } from './check-layout.mjs'

const unit=62, x=m=>33+(m-room.leftX)*unit, y=m=>35+(m+room.depth/2)*unit
const line=(x1,y1,x2,y2,stroke,width)=>`<line x1="${x(x1)}" y1="${y(y1)}" x2="${x(x2)}" y2="${y(y2)}" stroke="${stroke}" stroke-width="${width}"/>`
const box=(cx,cz,w,d,fill)=>`<rect x="${x(cx-w/2)}" y="${y(cz-d/2)}" width="${w*unit}" height="${d*unit}" rx="2" fill="${fill}"/>`
const text=(cx,cz,value,size=13)=>`<text x="${x(cx)}" y="${y(cz)}" text-anchor="middle" font-size="${size}">${value}</text>`
const left=room.leftX,right=room.rightX,front=-room.depth/2,back=-front
const parts=[box(room.centerX,0,room.width,room.depth,'#f7f2e7'),
  box(right+room.corridorWidth/2,0,room.corridorWidth,room.depth,'#dce5df')]
parts.push(line(left,front,right,front,'#554b41',4),line(left,back,right,back,'#554b41',4),
  line(left,front,left,back,'#554b41',4),line(right,front,right,back,'#554b41',4),
  box(0,front+.12,room.board.width,.15,'#33483e'),text(0,front+.55,'黑板'))
for(const [a,b] of room.windows) parts.push(line(left,a,left,b,'#8db6be',6))
for(const [a,b] of room.corridorWindows) parts.push(line(right,a,right,b,'#8db6be',6))
for(const [door,name] of [[room.frontDoor,'前门'],[room.rearDoor,'后门']]) {
  parts.push(line(right,door.start,right,door.end,'#f7f2e7',7),text(right+.60,(door.start+door.end)/2,name))
}
parts.push(text(right+room.corridorWidth/2,0,'走廊',18))
for(const s of seats) {
  const fox=s.column===1&&s.row===seating.fox.row, player=s.column===1&&s.row===seating.user.row
  parts.push(box(s.x,s.z,seating.deskWidth,seating.deskDepth,fox?'#d59855':player?'#81aaa3':'#c4a282'),
    box(s.x,s.z+seating.chairOffset,.40,.21,'#b9aa96'))
  if(fox||player) parts.push(text(s.x,s.z+.064,fox?'看山':'你',12))
}
for(const [i,j] of [[0,1],[3,4],[6,7]]) {
  const a=seating.columns[i]+seating.deskWidth/2,b=seating.columns[j]-seating.deskWidth/2
  parts.push(line(a,3.95,b,3.95,'#647a71',2),text((a+b)/2,4.34,(b-a).toFixed(2)+' m'))
}
const dir=new URL('../test-results/',import.meta.url)
await mkdir(dir,{recursive:true})
await writeFile(new URL('seat-plan.svg',dir),`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 816 700"><title>从讲台到后排，六排一三三一座位和右侧走廊</title><rect width="100%" height="100%" fill="#faf8f0"/><g font-family="Microsoft YaHei,sans-serif" fill="#453d32">${parts.join('\n')}</g></svg>`)
