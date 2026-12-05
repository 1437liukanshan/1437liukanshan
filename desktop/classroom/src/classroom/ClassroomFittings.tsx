import { useLoader } from '@react-three/fiber'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader } from 'three'
import { room } from './layout'

// u follows the folds along the rail. At the tie the gathered fabric draws
// toward the jamb, then opens out again at the hem.
function curtainPanel(phase:number) {
  const positions:number[] = [], indices:number[] = [], uv:number[] = [], colors:number[] = []
  const folds = 48, rows = 24
  for(let j=0;j<=rows;j++) {
    const v = j/rows
    const tie = Math.exp(-((v-.59-.055*Math.sin(phase))**2)/.038)
    for(let i=0;i<=folds;i++) {
      const u = i/folds
      const pleat = u*17 + .84*Math.sin(4.6*u+2*v+phase) + .7*v*Math.sin(5*v+phase)
      const wave = Math.sin(pleat) + .26*Math.sin(2*pleat+.7)
      const z = u*(.31+.12*v-.16*tie+.055*Math.sin(phase)) + .054*Math.sin(v*4+phase)*v
      const x = .037 + (.036+.028*v)*(1-.42*tie)*wave + .043*v*v
      positions.push(x,-(2.01+.035*Math.cos(phase))*v + (.021*wave+.028*Math.sin(u*5+phase))*v**3,z)
      uv.push(u*2, (1-v)*9)
      const thickness = .5 + .5*Math.cos(pleat)
      const hem = v>.98 || v<.018 || u<.018 || u>.982
      colors.push(1, .98, .95, hem ? .94 : .52+.30*thickness)
      if(i<folds && j<rows) {
        const a=j*(folds+1)+i, b=a+folds+1
        indices.push(a,b,a+1,a+1,b,b+1)
      }
    }
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position',new Float32BufferAttribute(positions,3))
  mesh.setAttribute('uv',new Float32BufferAttribute(uv,2))
  mesh.setAttribute('color',new Float32BufferAttribute(colors,4))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}
const panels = Array.from({length:6},(_,i)=>curtainPanel(i*1.92))
const clothUrl = new URL('../assets/realism/curtain-weave.jpg',import.meta.url).href

export function ClassroomFittings() {
  const cloth = useLoader(TextureLoader, clothUrl)
  cloth.colorSpace = SRGBColorSpace
  cloth.wrapS = cloth.wrapT = MirroredRepeatWrapping
  cloth.anisotropy = 4
  return <group name="window-and-ceiling-fittings">
    {room.windows.map(([a,b],windowIndex)=><group key={a} position-x={room.leftX+.17}>
      <mesh position={[0,3.15,(a+b)/2]} rotation-x={Math.PI/2}>
        <cylinderGeometry args={[.014,.014,b-a+.25,10]}/><meshStandardMaterial color="#a69d88"/>
      </mesh>
      {([a-.075,b+.075]).map((edge,i)=><mesh key={edge} geometry={panels[windowIndex*2+i]}
        position={[0,3.14,edge]} scale-z={i===0?1:-1} receiveShadow>
        <meshStandardMaterial map={cloth} vertexColors transparent depthWrite={false}
          emissive="#d6af85" emissiveIntensity={.23} side={DoubleSide} roughness={.98}/>
      </mesh>)}
    </group>)}
    {[-2.0,1.95].flatMap(x=>[-3.13,.08,3.05].map(z=><group key={x+','+z} position={[x,3.405,z]}>
      <mesh receiveShadow><boxGeometry args={[1.23,.065,.15]}/><meshStandardMaterial color="#c9c6b8"/></mesh>
      {[-.041,.041].map(offset=><mesh key={offset} position={[0,-.045,offset]} rotation-z={Math.PI/2}>
        <cylinderGeometry args={[.016,.016,1.13,10]}/>
        <meshStandardMaterial color="#eee9dd" emissive="#ede8d5" emissiveIntensity={.28}/>
      </mesh>)}
    </group>))}
  </group>
}
