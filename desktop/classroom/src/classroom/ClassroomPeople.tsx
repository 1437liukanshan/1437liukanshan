import { useLoader } from '@react-three/fiber'
import { Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const teacherUrl=new URL('../assets/people/literature-teacher.glb',import.meta.url).href

export function LiteratureTeacher(){
  const {scene}=useLoader(GLTFLoader,teacherUrl)
  const teacher=scene.children[0] as Mesh
  return <group name="literature-teacher" position={[1.29,.17,-4.53]} rotation-y={-.23} onClick={e=>e.stopPropagation()}>
    <mesh geometry={teacher.geometry} material={teacher.material} castShadow receiveShadow/>
    <mesh position={[.203,1.602,-.404]} rotation-x={-1.24} castShadow>
      <cylinderGeometry args={[.004,.005,.052,10]}/><meshStandardMaterial color="#e4d7ab" roughness={1}/>
    </mesh>
  </group>
}
