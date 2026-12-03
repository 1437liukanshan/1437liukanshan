import { useEffect } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { PCFShadowMap, PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Architecture } from './Architecture'
import { AfternoonLight } from './AfternoonLight'
import { Campus } from './Campus'
import { ClassroomFittings } from './ClassroomFittings'
import { Furniture } from './Furniture'
import { Kanshan } from './Kanshan'
import { StudyDesk } from './StudyDesk'
import { StudyMaterials } from './StudyMaterials'
import { FrontWallDetails } from './FrontWallDetails'
import { ReadingShelf } from './ReadingShelf'
import { MathTeacher } from './ClassroomPeople'
import { EntryCamera } from './EntryCamera'
import { SeatedCamera } from './SeatedCamera'
import { seats, seating } from './seating'
import { views, type ViewName } from './layout'

function InspectionCamera({ view, reset }: {view: ViewName, reset: number}) {
  const { camera, gl, invalidate } = useThree()
  useEffect(() => {
    const preset = views[view]
    const lens = camera as PerspectiveCamera
    lens.fov = preset.fov
    lens.position.fromArray(preset.eye)
    lens.updateProjectionMatrix()
    const controls = new OrbitControls(lens, gl.domElement)
    // Survey the room by looking around from a fixed inspection point.
    const direction = lens.position.clone().fromArray(preset.aim).sub(lens.position).normalize()
    controls.target.copy(lens.position).addScaledVector(direction,0.025)
    controls.enablePan = false
    controls.enableZoom = false
    controls.rotateSpeed = -0.32
    controls.minPolarAngle = 0.35
    controls.maxPolarAngle = Math.PI-0.35
    controls.update()
    const redraw = () => invalidate()
    controls.addEventListener('change', redraw)
    invalidate()
    return () => { controls.removeEventListener('change', redraw); controls.dispose() }
  }, [view, reset, camera, gl, invalidate])
  return null
}

type ClassroomProps = {
  view: ViewName, reset?: number, entering?: boolean,
  onEnter?: ()=>void, onArrival?: ()=>void
  chatting?:boolean, onChatReady?:()=>void
}
export function Classroom({view, reset=0, entering=false, onEnter, onArrival,chatting=false,onChatReady}: ClassroomProps) {
  const canEnter=view==='doorway' && !entering && !!onEnter
  return <Canvas shadows={{type:PCFShadowMap}} dpr={[1,1.6]} camera={{near:0.015, far:65}} frameloop="demand"
    fallback={<p>此浏览器未能创建 WebGL 场景。请使用支持硬件加速的桌面浏览器。</p>}>
    <AfternoonLight/>
    <Campus/>
    <ClassroomFittings/>
    <group onClick={canEnter ? e=>e.stopPropagation() : undefined}><Architecture/></group>
    <group onClick={canEnter ? e=>{
      e.stopPropagation()
      const seat=e.instanceId===undefined ? undefined : seats[e.instanceId]
      if(e.delta<=4 && seat?.row===seating.fox.row && seat.column===seating.fox.column) onEnter?.()
    } : undefined}><Furniture showPair={view==='seating'}/></group>
    <Kanshan onEnter={canEnter ? onEnter : undefined} seated={view==='seated' && !entering}
      chatting={chatting} onChatReady={onChatReady}/>
    <StudyDesk/><StudyMaterials/><FrontWallDetails/><ReadingShelf/><MathTeacher/>
    {entering && onArrival ? <EntryCamera onArrival={onArrival}/> :
      view==='seated' ? <SeatedCamera reset={reset}/> : <InspectionCamera view={view} reset={reset}/>}
  </Canvas>
}
