import { useLoader } from '@react-three/fiber'
import { useMemo, useEffect } from 'react'
import { BoxGeometry, RepeatWrapping, SRGBColorSpace, TextureLoader } from 'three'
import { room } from './layout'
import { floorOcclusion } from './floorOcclusion'

export type Finish = 'wall' | 'plaster' | 'stone' | 'floor' | 'wood' | 'board' | 'metal'
export type Dimensions = [number,number,number]
const urls = [
  new URL('../assets/realism/classroom-wall.jpg',import.meta.url).href,
  new URL('../assets/realism/plaster.jpg',import.meta.url).href,
  new URL('../assets/finishes/terrazzo.jpg',import.meta.url).href,
  new URL('../assets/finishes/varnished-wood.jpg',import.meta.url).href,
  new URL('../assets/finishes/chalkboard.jpg',import.meta.url).href
]

export function useArchitecturalFinishes() {
  const maps=useLoader(TextureLoader,urls)
  const ambient = useMemo(floorOcclusion,[])
  useEffect(()=>()=>ambient.dispose(),[ambient])
  return useMemo(()=>{
    for(const map of maps) {
      map.colorSpace=SRGBColorSpace
      map.wrapS=map.wrapT=RepeatWrapping
      map.anisotropy=4
      map.needsUpdate=true
    }
    return {
      wall:{map:maps[0],roughness:0.91}, plaster:{map:maps[1],roughness:0.95},
      floor:{map:maps[2],roughness:.62,aoMap:ambient},
      stone:{map:maps[2],roughness:0.57}, wood:{map:maps[3],roughness:0.59},
      board:{map:maps[4],roughness:0.96}, metal:{roughness:0.47,metalness:0.26}
    }
  },[maps,ambient])
}

// Use metres across adjacent wall pieces, and follow the length of each wooden member.
export function mapSurface(box:BoxGeometry, center:Dimensions, size:Dimensions, finish:Finish) {
  if(finish==='board' || finish==='metal') return
  const pos=box.attributes.position, normal=box.attributes.normal, uv=box.attributes.uv
  if(finish==='floor') {
    const floorUV = uv.clone()
    for(let i=0;i<pos.count;i++) floorUV.setXY(i,.5+pos.getX(i)/room.width,.5-pos.getZ(i)/room.depth)
    box.setAttribute('uv1',floorUV)
  }
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i)+center[0], y=pos.getY(i)+center[1], z=pos.getZ(i)+center[2]
    const side=Math.abs(normal.getX(i))>0.5, flat=Math.abs(normal.getY(i))>0.5
    const across=side?z:x, up=flat?z:y
    if(finish==='wall') uv.setXY(i,across/3.2,y/room.height)
    else if(finish==='wood') {
      const long=(side?size[2]:size[0]) >= (flat?size[2]:size[1])
      uv.setXY(i,(long?across:up)/1.55,(long?up:across)/0.54)
    } else {
      const metres=finish==='stone'||finish==='floor'?0.8:2.4
      uv.setXY(i,across/metres,up/metres)
    }
  }
  uv.needsUpdate=true
}
