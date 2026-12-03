import { useLoader } from '@react-three/fiber'
import { DoubleSide, SRGBColorSpace, TextureLoader } from 'three'

const treeUrl = new URL('../assets/realism/plane-tree.webp',import.meta.url).href
// Stagger the near crowns in world space. The backlit leaves cast shadows
// through the actual window openings as the player walks past.
const trees = [
  {x:-10.2,z:-12.1,h:8.0,yaw:.96,mirror:false},
  {x:-9.5,z:1.9,h:7.4,yaw:1.64,mirror:true},
  {x:-15.7,z:9.2,h:8.4,yaw:2.0,mirror:false},
]
export function CampusTrees() {
  const leaves = useLoader(TextureLoader,treeUrl)
  leaves.colorSpace = SRGBColorSpace
  leaves.anisotropy = 4
  const aspect = leaves.image.width / leaves.image.height
  return <group name="near-campus-trees">{trees.map(({x,z,h,yaw,mirror})=>
    <mesh key={z} position={[x,-4.2+h/2,z]} rotation-y={yaw} scale-x={mirror?-1:1} castShadow>
      <planeGeometry args={[h*aspect,h]}/>
      <meshBasicMaterial map={leaves} alphaTest={.30} side={DoubleSide} color={[1.16,1.12,1.03]}/>
    </mesh>
  )}</group>
}
