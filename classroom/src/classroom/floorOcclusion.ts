import { CanvasTexture } from 'three'
import { room } from './layout'
import { chairPose, seats } from './seating'

// Baked ambient occlusion in floor-plan coordinates. Direct sunlight and
// the shadows from the window mullions are still evaluated by the renderer.
export function floorOcclusion() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 1248
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(canvas.width / room.width, canvas.height / room.depth)
  ctx.translate(-room.leftX, room.depth / 2)
  function shade(x:number,z:number,rx:number,rz:number,opacity:number) {
    ctx.save()
    ctx.translate(x,z); ctx.scale(rx,rz)
    const shadow = ctx.createRadialGradient(0,0,0,0,0,1)
    shadow.addColorStop(0,`rgba(0,0,0,${opacity})`)
    shadow.addColorStop(.5,`rgba(0,0,0,${opacity*.55})`)
    shadow.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle = shadow; ctx.fillRect(-1,-1,2,2)
    ctx.restore()
  }
  for(const [index,seat] of seats.entries()) {
    const {x,z}=seat, chair=chairPose(seat,index)
    shade(x,z,.53,.46,.42)
    shade(chair.x,chair.z,.35,.32,.45)
    for(const side of [-1,1]) {
      for(const dz of [-.16,.16]) shade(x+side*.273,z+dz,.067,.062,.83)
      for(const dz of [-.162,.174]) {
        const dx=side*.167, c=Math.cos(chair.yaw), s=Math.sin(chair.yaw)
        shade(chair.x+dx*c+dz*s,chair.z+dz*c-dx*s,.058,.06,.83)
      }
    }
  }
  const map = new CanvasTexture(canvas)
  map.channel = 1
  return map
}
