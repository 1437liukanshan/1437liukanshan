import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MirroredRepeatWrapping, Object3D, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import { useLoader } from '@react-three/fiber'
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js'
import { chairPose, seats, seating, seatPosition } from './seating'
import { RedScarf } from './RedScarf'
import { FoldedNote } from './FoldedNote'
import { ClassmateLook, students } from './ClassmateLooks'
import { useShoulderTap } from './useShoulderTap'

import type { GameEvent,Turn } from './gomoku'

type Point = [number, number, number]
const ivory='#f2eee5', ink='#282727', navy='#283852', piping='#e2ded1'

// Sample a continuous head surface so that the muzzle and ears flow into the skull.
function headGeometry() {
  const resolution=52, extent=0.38, centerY=0.58
  const material=new MeshBasicMaterial()
  const field=new MarchingCubes(resolution,material,false,false,15000)
  field.isolation=0
  function blend(a:number,b:number,width:number) {
    const h=Math.max(width-Math.abs(a-b),0)/width
    return Math.min(a,b)-h*h*width*0.25
  }
  function oval(x:number,y:number,z:number,w:number,h:number,d:number) {
    return (Math.hypot(x/w,y/h,z/d)-1)*Math.min(w,h,d)
  }
  for(let k=0;k<resolution;k++) for(let j=0;j<resolution;j++) for(let i=0;i<resolution;i++) {
    const x=(2*i/resolution-1)*extent, y=(2*j/resolution-1)*extent+centerY
    const z=(2*k/resolution-1)*extent-0.075
    let distance=oval(x,y-0.56,z,0.205,0.217,0.163)
    distance=blend(distance,oval(x,y-0.585,z+0.146,0.139,0.112,0.15),0.052)
    // The ear shafts taper toward their tips and splay slightly outwards.
    const width=0.065-0.025*Math.max(-1,Math.min(1,(y-0.734)/0.1))
    const ear=oval(Math.abs(x)-0.12-(y-0.735)*0.16,y-0.734,z-0.003,width,0.10,0.065)
    field.field[i+resolution*(j+resolution*k)]=-blend(distance,ear,0.033)
  }
  field.update()
  const geometry=new BufferGeometry()
  for(const name of ['position','normal']) {
    const values=field.geometry.getAttribute(name).array.slice(0,field.count*3)
    geometry.setAttribute(name,new Float32BufferAttribute(values,3))
  }
  geometry.scale(extent,extent,extent).translate(0,centerY,-0.075)
  // Project the short nap across the back of the head; keep the parting on the underside.
  const points = geometry.attributes.position, uv = []
  for(let i=0;i<points.count;i++) {
    uv.push(points.getX(i)*7.5 + points.getZ(i)*2.3, points.getY(i)*7.5 + points.getZ(i)*2.1)
  }
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  field.geometry.dispose(); material.dispose()
  return geometry
}

function Oval({at,size,color,tilt=0}:{at:Point,size:Point,color:string,tilt?:number}) {
  return <mesh position={at} scale={size} rotation-x={tilt} castShadow receiveShadow>
    <sphereGeometry args={[1,32,24]}/><meshStandardMaterial color={color} roughness={0.77}/>
  </mesh>
}

function Cord({points,radius,color}:{points:Point[],radius:number,color:string}) {
  const curve=new CatmullRomCurve3(points.map(p=>new Vector3(...p)))
  return <mesh castShadow receiveShadow><tubeGeometry args={[curve,20,radius,10,false]}/>
    <meshStandardMaterial color={color} roughness={0.84}/>
  </mesh>
}

// Local origin is the top of the chair seat. The character faces -Z.
const classmateTransforms=students.map(({row,col,turn,scale})=>{
  const index=seats.findIndex(s=>s.row===row && s.column===col)
  const chair=chairPose(seats[index],index), pose=new Object3D()
  pose.position.set(chair.x,.458,chair.z-.04)
  pose.rotation.set(0,chair.yaw+turn*Math.PI/180,Math.sin(row*7+col)*.022,'YXZ')
  pose.scale.setScalar(scale)
  pose.updateMatrix()
  return pose.matrix
})

export function Kanshan({turn,onGameEvent,onEnter,seated,chatting,readingNote,passingNote,noteLanded,onPassChange,onReceiveNote,onChatReady,onInviteReady,noteDemo,rpsPulse=0,rps=false}:{
  turn?:Turn,onGameEvent?:(event:GameEvent)=>void,rpsPulse?:number,rps?:boolean,
  onEnter?:()=>void,seated:boolean,chatting:boolean,readingNote:boolean,passingNote:boolean,noteLanded:boolean,noteDemo:number,
  onPassChange:(active:boolean)=>void,onReceiveNote?:(pose:Matrix4)=>void,onChatReady?:()=>void,onInviteReady?:()=>void
}) {
  const fur = useLoader(TextureLoader,new URL('../assets/realism/short-nap.jpg',import.meta.url).href)
  fur.wrapS = fur.wrapT = MirroredRepeatWrapping
  fur.colorSpace = SRGBColorSpace
  fur.anisotropy = 4
  const geometry=useMemo(headGeometry,[])
  const uniformedFox=useRef<Group>(null), classmates=useRef<Group>(null)
  const held=useRef<Group>(null)
  function throwNote(){
    if(!held.current || !onReceiveNote)return false
    held.current.updateWorldMatrix(true,false)
    onReceiveNote(held.current.matrixWorld.clone())
    return true
  }
  const {upper,neck,eyes,scarf,hips,arms,paws,tap,passNote}=useShoulderTap(seated,chatting,onPassChange,noteDemo,noteLanded,throwNote,turn,onGameEvent,onChatReady,onInviteReady,rpsPulse)
  useLayoutEffect(()=>{
    const source=uniformedFox.current!, crowd=classmates.current!
    source.updateWorldMatrix(true,true)
    const inverse=source.matrixWorld.clone().invert()
    const batches:InstancedMesh[]=[]
    source.traverse(part=>{
      if(!(part instanceof Mesh)) return
      const local=new Matrix4().multiplyMatrices(inverse,part.matrixWorld)
      const batch=new InstancedMesh(part.geometry,part.material,classmateTransforms.length)
      classmateTransforms.forEach((pose,i)=>{
        batch.setMatrixAt(i,new Matrix4().multiplyMatrices(pose,local))
        if(part.name==='fur')batch.setColorAt(i,new Color(students[i].fur))
      })
      if(batch.instanceColor)batch.instanceColor.needsUpdate=true
      batch.instanceMatrix.needsUpdate=true
      batch.computeBoundingSphere()
      batch.castShadow=batch.receiveShadow=true
      crowd.add(batch)
      batches.push(batch)
    })
    return ()=>{for(const batch of batches){crowd.remove(batch);batch.dispose()}}
  },[geometry,fur])
  useEffect(()=>()=>geometry.dispose(),[geometry])
  const {x,z}=seatPosition(seating.fox.row,seating.fox.column)
  return <>
  <group name="kanshan-classmates" ref={classmates} onClick={e=>e.stopPropagation()}>
    {students.map(({row,col,look},i)=><group key={row+'-'+col} matrix={classmateTransforms[i]} matrixAutoUpdate={false}>
      <ClassmateLook look={look}/>
    </group>)}
  </group>
  <group name="kanshan" position={[x,0.458,z+seating.chairOffset-0.04]}
    onClick={e=>{
      e.stopPropagation()
      if(e.delta>4)return
      if(onEnter){onEnter();return}
      if(!seated || turn)return
      if(e.object.name==='note-chair-back'){
        if(!readingNote && onReceiveNote)passNote()
        return
      }
      const p=e.eventObject.worldToLocal(e.point.clone())
      // The scarf or fur can be the first surface hit in front of the padded target.
      if(e.object.name==='shoulder-tap-area' || (p.y>=.23 && p.y<=.49))tap()
    }}>
    {seated&&<mesh name="shoulder-tap-area" position={[0,.352,.012]} scale={[.275,.134,.18]}>
      <sphereGeometry args={[1,24,16]}/><meshBasicMaterial visible={false}/>
    </mesh>}
    {seated&&<mesh name="note-chair-back" position={[0,.291,.24]} rotation-x={.15}>
      <boxGeometry args={[.32,.098,.012]}/><meshBasicMaterial visible={false}/>
    </mesh>}
    <group ref={scarf}><RedScarf/></group>
    <group ref={uniformedFox}>
    <group ref={upper}>
    <group ref={neck} position={[0,.40,0]}><group position={[0,-.40,0]}>
    <mesh name="fur" geometry={geometry} castShadow receiveShadow>
      <meshPhysicalMaterial color={ivory} map={fur} bumpMap={fur} bumpScale={.0011}
        roughness={.97} sheen={.8} sheenRoughness={1} sheenColor="#e7dfd2"/>
    </mesh>
    <Oval at={[0,0.599,-0.287]} size={[0.084,0.073,0.058]} color={ink}/>
    <group ref={eyes} position-y={.623}>
      {[-1,1].map(s=><Oval key={s} at={[s*0.141,0,-0.146]} size={[0.016,0.02,0.016]} color={ink}/>)}
    </group>
    </group></group>
    <Oval at={[0,0.233,-0.009]} size={[0.185,0.233,0.139]} color={navy}/>
    <Oval at={[0,0.42,-0.002]} size={[0.153,0.041,0.132]} color="#354763"/>
    <Cord points={[[-0.15,0.37,0.077],[-0.086,0.348,0.122],[0,0.34,0.133],[0.086,0.348,0.122],[0.15,0.37,0.077]]} radius={0.005} color={piping}/>
    {[-1,1].map((s,i)=><group key={s} position={[s*.137,.36,0]} ref={arm=>{arms.current[i]=arm}}>
      <group position={[-s*.137,-.36,0]}>
      <Cord points={[[s*0.137,0.36,0],[s*0.196,0.285,-0.03],[s*0.204,0.288,-0.144],[s*0.147,0.32,-0.245]]} radius={0.048} color={navy}/>
      {[0.0,0.015].map(offset=><Cord key={offset} points={[[s*(0.157+offset),0.397,0.006],[s*(0.226+offset),0.307,-0.035],[s*(0.232+offset),0.31,-0.143],[s*(0.173+offset),0.345,-0.23]]} radius={0.005} color={piping}/>)}
      <group ref={paw=>{paws.current[i]=paw}}>
        <Oval at={[s*0.138,0.322,-0.263]} size={[0.04,0.025,0.051]} color={ink}/>
        {s===1 && turn && !rps && <group name="game-pencil" position={[.15,.326,-.285]} rotation={[-.38,0,-.33]}>
          <mesh castShadow><cylinderGeometry args={[.006,.006,.15,8]}/><meshStandardMaterial color="#be4a30"/></mesh>
          <mesh position-y={-.083} rotation-z={Math.PI}><coneGeometry args={[.006,.016,8]}/><meshStandardMaterial color="#deb87e"/></mesh>
          <mesh position-y={-.093} rotation-z={Math.PI}><coneGeometry args={[.002,.006,8]}/><meshStandardMaterial color="#382e35"/></mesh>
          <mesh position-y={.079}><cylinderGeometry args={[.006,.006,.008,8]}/><meshStandardMaterial color="#ecd6a1"/></mesh>
        </group>}
        {s===1 && passingNote && onReceiveNote && <group ref={held} name="held-note" position={[.138,.334,-.317]} rotation={[-.24,.12,.08]}>
          <FoldedNote interactive={false}/>
        </group>}
      </group>
      </group>
    </group>)}
    </group>
    <group ref={hips}>
    <Oval at={[0,0.121,0.134]} size={[0.061,0.058,0.057]} color={ivory}/>
    {[-1,1].map(s=><group key={s}>
      <Cord points={[[s*0.083,0.071,-0.018],[s*0.088,0.065,-0.152],[s*0.091,0.019,-0.19],[s*0.092,-0.235,-0.189]]} radius={0.038} color={ink}/>
      <Oval at={[s*0.092,-0.251,-0.214]} size={[0.045,0.035,0.074]} color={ink}/>
    </group>)}
    </group>
    </group>
  </group></>
}
