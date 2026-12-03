import { useLoader } from '@react-three/fiber'
import { Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const teacherUrl=new URL('../assets/people/math-teacher.glb',import.meta.url).href

export function MathTeacher(){
  const {scene}=useLoader(GLTFLoader,teacherUrl)
  const teacher=scene.children[0] as Mesh
  return <mesh name="math-teacher" position={[1.46,.17,-4.52]} rotation-y={-.08}
    geometry={teacher.geometry} material={teacher.material} castShadow receiveShadow
    onClick={e=>e.stopPropagation()}/>
}
