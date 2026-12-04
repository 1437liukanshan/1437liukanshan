import { useLoader } from '@react-three/fiber'
import { BoxGeometry, Color, Float32BufferAttribute, TextureLoader } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// One open classroom bookcase in the gap between the chalkboard and the windows.
function shelfBooks() {
  const parts:BoxGeometry[] = []
  const covers=['#667875','#984d3f','#a89569','#4c6572','#a69c83','#7f745d','#d1bca2']
  function piece(w:number,h:number,d:number,x:number,y:number,z:number,color:string,tilt:number) {
    const box=new BoxGeometry(w,h,d).rotateZ(tilt).translate(x,y,z)
    const ink=new Color(color), colors=[]
    for(let i=0;i<box.attributes.position.count;i++) colors.push(ink.r,ink.g,ink.b)
    box.setAttribute('color',new Float32BufferAttribute(colors,3))
    parts.push(box)
  }
  for(let row=0;row<4;row++) {
    let x=-.34
    for(let i=0;i<14-row%3;i++) {
      const n=i*13+row*23
      const w=.023+(n%11)*.002, h=.204+(n%17)*.005
      const tilt=i===0?.11:i>10?-.10:0
      const y=.105+row*.37+h*.5+.5*w*Math.abs(Math.sin(tilt))
      const z=.021+(n%8)*.003, tint=covers[n%covers.length]
      piece(w,h,.185,x,y,z,'#d4c7ad',tilt)
      piece(w+.002,h+.002,.009,x,y,z+.092,tint,tilt)
      piece(.002,h+.002,.187,x-w*.49,y,z,tint,tilt)
      if(i%4!==0) piece(w*.72,.019,.001,x-.25*h*Math.sin(tilt),y+.25*h,z+.097,'#cec5ad',tilt)
      x+=w+.007+(i===6?.032:0)
    }
  }
  const geometry=mergeGeometries(parts)
  parts.forEach(part=>part.dispose())
  return geometry
}
const books=shelfBooks()
export function ReadingShelf() {
  const map=useLoader(TextureLoader,new URL('../assets/finishes/varnished-wood.jpg',import.meta.url).href)
  const wood={map,roughness:.68}
  return <group name="reading-shelf" position={[-3.48,.17,-4.78]}>
    <mesh position={[0,.80,-.125]} receiveShadow><boxGeometry args={[.86,1.55,.018]}/>
      <meshStandardMaterial color="#716150" roughness={.91}/>
    </mesh>
    {[-.425,.425].map(x=><mesh key={x} position={[x,.80,0]} castShadow receiveShadow>
      <boxGeometry args={[.027,1.59,.28]}/><meshStandardMaterial {...wood} color="#c7b29b"/>
    </mesh>)}
    {[.09,.46,.83,1.20,1.58].map(y=><mesh key={y} position={[0,y,0]} castShadow receiveShadow>
      <boxGeometry args={[.87,.028,.292]}/><meshStandardMaterial {...wood} color="#cbb49a"/>
    </mesh>)}
    <mesh geometry={books} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={.9}/></mesh>
  </group>
}
