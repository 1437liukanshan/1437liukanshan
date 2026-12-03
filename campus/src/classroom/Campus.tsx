import { useLoader } from '@react-three/fiber'
import { BackSide, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader } from 'three'
import { CampusTrees } from './CampusTrees'

const campusUrl = new URL('../assets/realism/campus-afternoon.jpg',import.meta.url).href

export function Campus() {
  const campus = useLoader(TextureLoader,campusUrl)
  campus.colorSpace = SRGBColorSpace
  campus.wrapS = MirroredRepeatWrapping
  campus.repeat.x = -3
  campus.offset.x = 2.74
  campus.anisotropy = 4
  return <group name="campus-exterior">
    <mesh position-y={2.4}>
      <cylinderGeometry args={[24,24,34,96,1,true]}/>
      <meshBasicMaterial map={campus} color={[1.42,1.37,1.3]} side={BackSide} fog={false}/>
    </mesh>
    <CampusTrees/>
  </group>
}
