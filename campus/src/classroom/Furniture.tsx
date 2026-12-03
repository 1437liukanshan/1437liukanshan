import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useLoader } from '@react-three/fiber'
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, InstancedMesh, Matrix4, Object3D,
  SRGBColorSpace, TextureLoader, Vector3, type BufferGeometry, type MeshStandardMaterialParameters
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { chairPose, seating, seats, seatPosition } from './seating'

type Point = [number, number, number]
type Surface = 'wood' | 'edge' | 'laminate' | 'frame' | 'tray' | 'feet' | 'hardware'

// A moulded plywood back bows towards the student's backrest and narrows at the corners.
function chairBack(cz:number) {
  const indexed=new BoxGeometry(0.405,0.165,0.023,24,8,1)
  const pos=indexed.attributes.position
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i), y=pos.getY(i)
    const u=x/0.2025, v=y/0.0825
    const corner=Math.max(0,(Math.abs(u)-0.88)/0.12)
    const shapedY=y*(1-0.12*corner*corner)+0.005*(1-u*u)
    pos.setXYZ(i,x*(1-0.018*v*v),shapedY,pos.getZ(i)+0.022*(1-(x/0.167)**2))
  }
  indexed.computeVertexNormals()
  const back=indexed.toNonIndexed()
  indexed.dispose()
  return back.rotateX(0.15).translate(0,0.755,cz+0.173)
}

// Bake one set of furniture by finish, then reuse it at each seat.
function buildFurniture() {
  const emptyParts = ():Record<Surface,BufferGeometry[]> => ({wood:[],edge:[],laminate:[],frame:[],tray:[],feet:[],hardware:[]})
  const desk = emptyParts(), chair = emptyParts()
  let parts = desk
  function panel(surface: Surface, size: Point, center: Point, radius: number, tilt=0) {
    const g = new RoundedBoxGeometry(...size,1,radius)
    g.rotateX(tilt).translate(...center)
    parts[surface].push(g)
  }
  function tube(surface: Surface, a: Point, b: Point, radius: number) {
    const start = new Vector3(...a), end = new Vector3(...b)
    const direction = end.clone().sub(start)
    const g = new CylinderGeometry(radius,radius,direction.length(),8).toNonIndexed()
    g.applyMatrix4(new Matrix4().makeRotationFromQuaternion(
      new Object3D().quaternion.setFromUnitVectors(new Vector3(0,1,0),direction.normalize())
    ))
    g.translate(...start.lerp(end,0.5).toArray())
    parts[surface].push(g)
  }
  const top = seating.deskHeight, cz = seating.chairOffset
  panel('edge',[seating.deskWidth,0.03,seating.deskDepth],[0,top-0.016,0],0.01)
  panel('laminate',[seating.deskWidth+0.001,0.002,seating.deskDepth+0.001],[0,top-0.019,0],0.001)
  panel('wood',[seating.deskWidth-0.005,0.012,seating.deskDepth-0.005],[0,top-0.006,0],0.005)
  // A metal book box, open towards the seated student.
  panel('tray',[0.56,0.017,0.35],[0,0.585,-0.014],0.006)
  panel('tray',[0.56,0.13,0.016],[0,0.65,-0.18],0.006)
  tube('tray',[-0.271,0.592,0.16],[0.271,0.592,0.16],0.009)
  for (const sign of [-1,1]) {
    parts = desk
    const x = sign*0.273
    panel('tray',[0.016,0.14,0.36],[x,0.655,-0.014],0.006)
    for (const z of [-0.16,0.16]) {
      tube('frame',[x,0.023,z],[x,0.735,z],0.017)
      tube('feet',[x,0.003,z],[x,0.038,z],0.021)
    }
    tube('frame',[x,0.27,-0.16],[x,0.27,0.16],0.011)
    tube('hardware',[x,0.144,-0.16],[x,0.155,-0.16],0.018)
    parts = chair
    // The back uprights continue above the seat and lean away from the desk.
    const cx = sign*0.167
    tube('frame',[cx,0.024,cz-0.162],[cx,0.436,cz-0.124],0.015)
    tube('frame',[cx,0.024,cz+0.174],[cx,0.435,cz+0.135],0.015)
    tube('frame',[cx,0.435,cz+0.135],[cx,0.84,cz+0.199],0.015)
    // Steel rivets fasten the plywood to the uprights. Caps cover the open tube ends.
    tube('hardware',[cx,0.765,cz+0.174],[cx,0.765,cz+0.206],0.010)
    tube('hardware',[cx,0.765,cz+0.155],[cx,0.765,cz+0.166],0.009)
    tube('feet',[cx,0.838,cz+0.199],[cx,0.846,cz+0.2],0.0155)
    tube('frame',[cx,0.39,cz-0.124],[cx,0.39,cz+0.15],0.013)
    for (const z of [cz-0.162,cz+0.174])
      tube('feet',[cx,0.002,z],[cx,0.035,z],0.019)
  }
  parts = desk
  tube('frame',[-0.273,0.42,-0.16],[0.273,0.42,-0.16],0.013)
  parts = chair
  panel('wood',[0.406,0.028,0.355],[0,0.443,cz],0.013)
  parts.wood.push(chairBack(cz))
  const result = [desk,chair].flatMap(parts=>Object.entries(parts).filter(([,pieces])=>pieces.length).map(([surface, pieces])=>{
    const geometry = mergeGeometries(pieces)!
    pieces.forEach(g=>g.dispose())
    const isChair = parts===chair
    if(isChair) geometry.translate(0,0,-cz)
    return {surface: surface as Surface, geometry, isChair}
  }))
  return result
}

const finishes:Record<Surface,MeshStandardMaterialParameters> = {
  wood:{color:'#ffffff',roughness:1},edge:{color:'#846346',roughness:0.64},
  laminate:{color:'#b3946f',roughness:0.72},frame:{color:'#747e7a',roughness:0.48,metalness:0.37},
  tray:{color:'#9aa29e',roughness:0.63,metalness:0.23},feet:{color:'#464a46',roughness:0.91},
  hardware:{color:'#c0c5c1',roughness:0.37,metalness:0.62}
}
const veneerUrls=[
  new URL('../assets/realism/desk-veneer.jpg',import.meta.url).href,
  new URL('../assets/finishes/classroom-varnish.jpg',import.meta.url).href
]
function Veneer() {
  const [map,roughnessMap]=useLoader(TextureLoader,veneerUrls)
  useMemo(()=>{
    map.colorSpace=SRGBColorSpace
    map.anisotropy=roughnessMap.anisotropy=4
    map.needsUpdate=roughnessMap.needsUpdate=true
  },[map,roughnessMap])
  return <meshStandardMaterial {...finishes.wood} map={map} roughnessMap={roughnessMap}
    onBeforeCompile={shader=>{
      // Select one of four panels without changing the global seat instance IDs used for picking.
      shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
        int finishId = (gl_InstanceID * 3 + gl_InstanceID / ${seating.columns.length}) % 4;
        vec2 tile = vec2(float(finishId % 2), float(finishId / 2));
        vMapUv = (tile + clamp(vMapUv, 0.003, 0.997)) * 0.5;
        vRoughnessMapUv = vMapUv;
      `)
    }}/>
}
function FurnitureBatch({surface,geometry,isChair}: {surface: Surface,geometry: BufferGeometry,isChair:boolean}) {
  const ref = useRef<InstancedMesh>(null)
  useLayoutEffect(()=>{
    const mesh=ref.current!
    const matrix=new Matrix4(), tint=new Color()
    seats.forEach((seat,index)=>{
      const {x,z,row,column}=seat
      const pose=isChair?chairPose(seat,index):{x,z,yaw:0}
      matrix.makeRotationY(pose.yaw).setPosition(pose.x,0,pose.z)
      mesh.setMatrixAt(index,matrix)
      const shade = surface==='wood' ? 0.87+((row*7+column*11)%9)*0.022 : 1
      mesh.setColorAt(index,tint.setRGB(shade,shade,shade))
    })
    mesh.instanceMatrix.needsUpdate=true
    if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true
    mesh.computeBoundingSphere()
  },[surface,isChair])
  return <instancedMesh ref={ref} args={[geometry,undefined,seats.length]} castShadow receiveShadow>
    {surface==='wood'?<Veneer/>:<meshStandardMaterial {...finishes[surface]}/>}
  </instancedMesh>
}

function SeatLabel({role}: {role:'fox'|'user'}) {
  const {row,column}=seating[role], {x,z}=seatPosition(row,column)
  const texture=useMemo(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=448; canvas.height=96
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle=role==='fox'?'#67462b':'#30574f'
    ctx.beginPath(); ctx.roundRect(2,2,444,90,22); ctx.fill()
    ctx.fillStyle='#fff7e7'; ctx.font='500 42px "Microsoft YaHei", sans-serif'
    ctx.textAlign='center'; ctx.textBaseline='middle'
    ctx.fillText(role==='fox'?'刘看山 · 第四排':'你 · 第五排',224,46)
    const t=new CanvasTexture(canvas); t.colorSpace=SRGBColorSpace
    return t
  },[role])
  useEffect(()=>()=>texture.dispose(),[texture])
  return <sprite position={[x,role==='fox'?1.53:1.03,z+seating.chairOffset]} scale={[0.69,0.15,1]}>
    <spriteMaterial map={texture} transparent toneMapped={false} depthWrite={false}/>
  </sprite>
}

export function Furniture({showPair}: {showPair:boolean}) {
  const batches = useMemo(buildFurniture,[])
  useEffect(()=>()=>batches.forEach(({geometry})=>geometry.dispose()),[batches])
  return <group name="classroom-furniture">
    {batches.map(batch=><FurnitureBatch key={batch.surface+String(batch.isChair)} {...batch}/>)}
    {showPair&&<><SeatLabel role="fox"/><SeatLabel role="user"/></>}
  </group>
}
