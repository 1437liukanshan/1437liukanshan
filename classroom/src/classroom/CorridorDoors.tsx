import { useLoader } from '@react-three/fiber'
import { TextureLoader } from 'three'
import { room } from './layout'

function DoorLeaf({z,width,height,angle}:{z:number,width:number,height:number,angle:number}) {
  const wood=useLoader(TextureLoader,new URL('../assets/finishes/varnished-wood.jpg',import.meta.url).href)
  const top=height-.07, mid=1.03
  return <group position={[room.rightX+.12,0,z]} rotation-y={angle}>
    {[[mid/2+.018,width/2,mid,width],[top-.065,width/2,.13,width],
      [(mid+top)/2,.048,top-mid,.096],[(mid+top)/2,width-.048,top-mid,.096]].map(([y,d,h,w],i)=>
      <mesh key={i} position={[0,y,d]} castShadow receiveShadow>
        <boxGeometry args={[.046,h,w]}/><meshStandardMaterial map={wood} color="#ceb696" roughness={.63}/>
      </mesh>)}
    <mesh position={[0,(mid+top)/2,width/2]}>
      <boxGeometry args={[.008,top-mid-.12,width-.19]}/>
      <meshStandardMaterial color="#b7d5d0" transparent opacity={.13} depthWrite={false} roughness={.23}/>
    </mesh>
    <mesh position={[-.047,.97,width-.11]}><boxGeometry args={[.052,.035,.13]}/>
      <meshStandardMaterial color="#b3b4a9" roughness={.35} metalness={.72}/>
    </mesh>
  </group>
}
export function CorridorDoors() {
  const front=room.frontDoor, rear=room.rearDoor
  return <group name="corridor-doors">
    <DoorLeaf z={front.start+.043} width={front.end-front.start-.086} height={front.height} angle={1.06}/>
    <DoorLeaf z={rear.end-.043} width={rear.end-rear.start-.086} height={rear.height} angle={.05}/>
    {room.corridorWindows.map(([a,b])=><mesh key={a} position={[room.rightX,1.91,(a+b)/2]} rotation-y={-Math.PI/2}>
      <planeGeometry args={[b-a-.05,1.65]}/>
      <meshStandardMaterial color="#bad4cf" roughness={.15} transparent opacity={.09} depthWrite={false}/>
    </mesh>)}
  </group>
}
