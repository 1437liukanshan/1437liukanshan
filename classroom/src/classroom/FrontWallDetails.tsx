import { useLayoutEffect } from 'react'
import { useLoader } from '@react-three/fiber'
import { SRGBColorSpace, TextureLoader } from 'three'
import { room } from './layout'

const images=[
  new URL('../assets/study/banner.jpg',import.meta.url).href,
  new URL('../assets/study/countdown.jpg',import.meta.url).href,
  new URL('../assets/study/clock.jpg',import.meta.url).href,
  new URL('../assets/study/poetry-board.png',import.meta.url).href
]
export function FrontWallDetails(){
  const maps=useLoader(TextureLoader,images)
  useLayoutEffect(()=>{
    for(const map of maps){map.colorSpace=SRGBColorSpace;map.anisotropy=4;map.needsUpdate=true}
  },[maps])
  const [banner,countdown,clock,notes]=maps
  return <group name="front-wall-details" position-z={-room.depth/2}>
    {/* Chalk rests on the board rail; a felt eraser and open lesson notes are within reach. */}
    {[-1.79,-1.70,.93].map((x,i)=><mesh key={x} position={[x,1.037,.222]} rotation={[.04,.09*i,Math.PI/2]} castShadow>
      <cylinderGeometry args={[.006,.005,.067-i*.009,8]}/><meshStandardMaterial color={i===2?'#ddd49e':'#e0dfce'} roughness={1}/>
    </mesh>)}
    <group position={[1.16,1.04,.216]} rotation-y={.09}>
      <mesh><boxGeometry args={[.124,.022,.049]}/><meshStandardMaterial color="#706953" roughness={1}/></mesh>
      <mesh position-y={.018}><boxGeometry args={[.127,.016,.052]}/><meshStandardMaterial color="#8c5940"/></mesh>
    </group>
    <group position={[-.23,1.249,1.01]} rotation-y={-.14}>
      <mesh castShadow><boxGeometry args={[.35,.012,.235]}/><meshStandardMaterial color="#857e61"/></mesh>
      <mesh position-y={.011}><boxGeometry args={[.336,.009,.228]}/><meshStandardMaterial color="#ded6bf"/></mesh>
      <mesh position={[.01,.018,.01]} rotation-y={.06}><boxGeometry args={[.16,.002,.215]}/><meshStandardMaterial color="#ebe3cf"/></mesh>
    </group>
    <mesh position={[0,2.82,.096]} receiveShadow><planeGeometry args={[5.05,.505]}/><meshStandardMaterial map={banner} roughness={.94}/></mesh>
    <mesh position={[3.49,1.91,.105]} castShadow receiveShadow><boxGeometry args={[.7,.82,.032]}/><meshStandardMaterial color="#b4a894"/></mesh>
    <mesh position={[3.49,1.91,.123]} receiveShadow><planeGeometry args={[.67,.79]}/><meshStandardMaterial map={countdown}/></mesh>
    <mesh position={[-3.22,2.78,.128]} rotation-x={Math.PI/2} castShadow receiveShadow><cylinderGeometry args={[.243,.243,.083,56]}/><meshStandardMaterial color="#4c504b" roughness={.53}/></mesh>
    <mesh position={[-3.22,2.78,.171]} receiveShadow><circleGeometry args={[.222,56]}/><meshStandardMaterial map={clock}/></mesh>
    <mesh position={[0,room.board.centerY,.176]} receiveShadow>
      <planeGeometry args={[room.board.width-.16,room.board.height-.12]}/>
      <meshStandardMaterial map={notes} transparent depthWrite={false} roughness={1}/>
    </mesh>
  </group>
}
