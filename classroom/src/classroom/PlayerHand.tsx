import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, MathUtils, PerspectiveCamera, Vector3 } from 'three'

export type HandSign = '石头' | '剪刀' | '布'
const skin='#e5b293'

// A tapered oval section follows each bent finger from knuckle to fingertip.
function Finger({length, radius, curled}:{length:number,radius:number,curled:boolean}){
  const geometry=useMemo(()=>{
    const path=new CatmullRomCurve3((curled?
      [[0,-.05,0],[0,.29,.06],[0,.42,.34],[0,.22,.53],[0,.02,.45]]:
      [[0,-.05,0],[0,.34,.015],[0,.68,.04],[0,.94,.06],[0,1,.07]]
    ).map(([x,y,z])=>new Vector3(x*length,y*length,z*length)))
    const vertices:number[]=[],indices:number[]=[]
    for(let i=0;i<=24;i++){
      const t=i/24,p=path.getPoint(t),v=path.getTangent(t)
      const r=radius*(1-.24*t)*Math.sqrt(Math.max(.0001,1-Math.max(0,(t-.84)/.16)**2))
      for(let j=0;j<16;j++){
        const a=j*Math.PI/8,s=r*Math.sin(a)*.88
        vertices.push(p.x+r*Math.cos(a),p.y-v.z*s,p.z+v.y*s)
        if(i<24){const k=i*16+j,b=i*16+(j+1)%16;indices.push(k,k+16,b,b,k+16,b+16)}
      }
    }
    const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();return g
  },[length,radius,curled])
  useEffect(()=>()=>geometry.dispose(),[geometry])
  return <mesh geometry={geometry}><meshStandardMaterial color={skin} roughness={.82}/></mesh>
}

export function PlayerHand({sign,shaking}:{sign:HandSign,shaking:boolean}){
  const root=useRef<Group>(null),start=useRef(0)
  useFrame(({camera,invalidate})=>{
    const g=root.current!,lens=camera as PerspectiveCamera
    const h=.44*Math.tan(MathUtils.degToRad(lens.fov/2)),w=h*lens.aspect
    if(!shaking)start.current=0
    else if(!start.current)start.current=performance.now()
    const bounce=shaking?Math.sin((performance.now()-start.current)*.013)*.019:0
    g.position.set(Math.min(.18,w*.46),-h*.56+bounce,-.44).applyQuaternion(camera.quaternion).add(camera.position)
    g.quaternion.copy(camera.quaternion);g.rotateZ(.26);g.rotateY(-.36);g.rotateX(-.20)
    g.scale.setScalar(Math.min(1,w/.135))
    if(shaking)invalidate()
  })
  return <group ref={root} name="player-rps-hand">
    <mesh position-y={-.045} scale={[.031,.044,.022]}><sphereGeometry/><meshStandardMaterial color={skin}/></mesh>
    <mesh position-y={-.086} scale={[1,1,.74]}><cylinderGeometry args={[.034,.038,.068,32]}/><meshStandardMaterial color="#34445e"/></mesh>
    <mesh scale={[.049,.058,.025]}><sphereGeometry args={[1,36,28]}/><meshStandardMaterial color={skin}/></mesh>
    {[.074,.082,.075,.058].map((length,i)=>{
      const curled=sign==='石头'||(sign==='剪刀'&&i>=2)
      return <group key={i} position={[(i-1.5)*.020,.037-Math.abs(i-1)*.004,0]} rotation-z={(1.4-i)*(sign==='剪刀'?.22:.11)}>
        <Finger length={length} radius={.0108-i*.00045} curled={curled}/>
      </group>
    })}
    <group position={[-.034,-.018,.007]} rotation={[.45,0,sign==='布'?.92:-.64]}>
      <Finger length={.064} radius={.014} curled={false}/>
    </group>
  </group>
}
