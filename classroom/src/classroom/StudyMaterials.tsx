import { useLayoutEffect, useRef } from 'react'
import { useLoader } from '@react-three/fiber'
import { Color, InstancedMesh, LatheGeometry, Object3D, SRGBColorSpace, TextureLoader, Vector2 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { BoxGeometry, CylinderGeometry, PlaneGeometry } from 'three'
import { seats, seating } from './seating'

const printed=['math','workbook','chinese','revision','exam','scratch'] as const
type Print=typeof printed[number]
type Kind=Print|'paper'|'cover'|'bottle'|'cap'|'case'
type Triple=[number,number,number]
type Item={at:Triple,size:Triple,yaw:number,color:string}
const layouts:Record<Kind,Item[]>={math:[],workbook:[],chinese:[],revision:[],exam:[],scratch:[],paper:[],cover:[],bottle:[],cap:[],case:[]}
const coverColors=['#476964','#bc8356','#5b6676','#d5c8a8']
const cupColors=['#879d9b','#827977','#b2ab91','#688084']
const pageColors=['#e6ddc5','#d6cdb8','#efe8d8']
const ownSheetIndex:Partial<Record<Kind,number>>={}
for(const {x,z,row,column} of seats){
  let seed=(row*7919+column*1543)>>>0
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  function add(kind:Kind,dx:number,y:number,dz:number,size:Triple,yaw=0,color='#ffffff'){
    if(own && (kind==='scratch'||kind==='exam'))ownSheetIndex[kind]=layouts[kind].length
    layouts[kind].push({at:[x+dx,seating.deskHeight+y,z+dz],size,yaw,color})
  }
  const own=row===seating.user.row&&column===seating.user.column
  const fox=row===seating.fox.row&&column===seating.fox.column
  const side=own?1:(random()<0.5?-1:1)
  const stackX=side*(own?0.254:0.21+0.025*random())
  const count=own?3:fox?4:Math.floor(random()**1.55*12)
  let height=0
  for(let i=0;i<count;i++){
    const book=Math.floor(random()*4)
    const dx=stackX+(random()-.5)*.016,dz=-.106+(random()-.5)*.03
    const width=(own ? .138 : .155)+random()*.018, depth=.191+random()*.022
    const thickness=.012+random()*.015, angle=(random()-.5)*.15
    add('paper',dx,height+thickness/2,dz,[width-.003,thickness,depth-.003],angle,pageColors[i%3])
    add('cover',dx-Math.cos(angle)*width/2,height+thickness/2,dz+Math.sin(angle)*width/2,[.003,thickness,depth],angle,coverColors[book])
    add('cover',dx,height+thickness+.001,dz,[width,.002,depth],angle,coverColors[book])
    height+=thickness+.002
    if(i===count-1) add(printed[book],dx,height+.0004,dz,[width,1,depth],angle)
  }
  const sheetX=own ? .089 : -side*(.064+.028*random())
  const sheetZ=own ? .071 : .042+(random()-.5)*.075
  const angle=(random()-.5)*(own?.15:.45)
  if(own || random()>.16) {
    add('exam',sheetX,.0006,sheetZ,[.193,1,.232],angle)
    if(own || random()>.64) add('scratch',sheetX-.054,.0011,sheetZ+.045,[.125,1,.118],angle-.055)
  }
  if(own || random()<.42) {
    const bx=own?-.285:-side*.263, bz=own?-.183:-.169
    const h=.142+random()*.047
    add('bottle',bx,h/2,bz,[.058,h,.058],0,cupColors[(row+column)%4])
    add('cap',bx,h+.011,bz,[.052,.022,.052],0,'#575b54')
  }
  if(!own && !fox && random()<.49){
    add('case',side*.202,.022,.11,[.151,.044,.057],(random()-.5)*.36,['#677574','#8d7972','#4f5860'][(row+column)%3])
  }
}

const shapes={
  flat:new PlaneGeometry().rotateX(-Math.PI/2),block:new BoxGeometry(),
  bottle:new LatheGeometry([[0,-.5],[.43,-.5],[.49,-.478],[.5,-.44],[.5,.35],[.48,.405],[.37,.455],[.35,.5],[0,.5]].map(([x,y])=>new Vector2(x,y)),32),
  cap:new CylinderGeometry(.46,.49,1,32),
  case:new RoundedBoxGeometry(1,1,1,2,.20)
}
// Loose A4 sheets settle on the desk with a slight lift at their far corners.
const loosePage = new PlaneGeometry(1,1,12,8).rotateX(-Math.PI/2)
const paperVertices = loosePage.attributes.position
for(let i=0;i<paperVertices.count;i++) {
  const u=paperVertices.getX(i)+.5, v=paperVertices.getZ(i)+.5
  paperVertices.setY(i,.003*(u**5*(1-v)**3 + .45*(1-u)**5*v**3))
}
loosePage.computeVertexNormals()
const printUrls=printed.map(key=>new URL(`../assets/study/${key}.jpg`,import.meta.url).href)
function Batch({kind,map,onDraft}:{kind:Kind,onDraft?:()=>void,map?:ReturnType<TextureLoader['load']>}) {
  const ref=useRef<InstancedMesh>(null)
  const items=layouts[kind]
  const geometry=kind==='exam'||kind==='scratch'?loosePage:map?shapes.flat:kind==='bottle'||kind==='cap'||kind==='case'?shapes[kind]:shapes.block
  useLayoutEffect(()=>{
    if(map){map.colorSpace=SRGBColorSpace;map.anisotropy=4;map.needsUpdate=true}
    const mesh=ref.current!, pose=new Object3D(), tint=new Color()
    items.forEach(({at,size,yaw,color},i)=>{
      pose.position.fromArray(at);pose.rotation.set(0,yaw,0);pose.scale.fromArray(size);pose.updateMatrix()
      mesh.setMatrixAt(i,pose.matrix);mesh.setColorAt(i,tint.set(color))
    })
    mesh.instanceMatrix.needsUpdate=true
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
    mesh.computeBoundingSphere()
  },[items,map])
  return <instancedMesh onClick={onDraft && ownSheetIndex[kind]!==undefined?e=>{
    if(e.instanceId===ownSheetIndex[kind]){e.stopPropagation();if(e.delta<=4)onDraft()}
  }:undefined} ref={ref} args={[geometry,undefined,items.length]} castShadow={!map} receiveShadow>
    <meshStandardMaterial map={map} roughness={kind==='bottle'?.31:.88} metalness={kind==='bottle'?.40:0}
      onBeforeCompile={shader=>{
        if(kind!=='paper') return
        shader.vertexShader='varying vec3 pagePosition;\n'+shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\npagePosition = position;')
        shader.fragmentShader='varying vec3 pagePosition;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          float sheets = (pagePosition.y + .5) * 31.0 + .16*sin(pagePosition.x*8.0+pagePosition.z*11.0);
          float detail = 1.0 - smoothstep(.18,.60,fwidth(sheets));
          diffuseColor.rgb *= .94 - detail * .22 * pow(.5+.5*cos(sheets*6.28318),5.0);
        `)
      }} customProgramCacheKey={()=>kind==='paper'?'page-edges':'unprinted'}/>
  </instancedMesh>
}
export function StudyMaterials({onDraft}:{onDraft?:()=>void}){
  const maps=useLoader(TextureLoader,printUrls)
  return <group name="classroom-study-materials">{(Object.keys(layouts) as Kind[]).map(kind=>
    <Batch onDraft={onDraft} key={kind} kind={kind} map={maps[printed.indexOf(kind as Print)]}/>
  )}</group>
}
