import {Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ClassroomChat} from '../classroom/ClassroomChat'
import {officeOpening,readMemory,remember} from '../classroom/memory'
import {SceneTravel,travel} from '../classroom/SceneTravel'
import type {ReplyProvider} from '../classroom/classroomDialogue'
import {OfficeWhack,OfficeTidy} from './OfficeGames'
import './officeGames.css'
import {Canvas,useLoader,useThree,useFrame} from '@react-three/fiber'
import {CanvasTexture,Group,Mesh,PerspectiveCamera,SRGBColorSpace,VSMShadowMap,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'

import {OfficeInterior,companionSeat,deskSide,rowDepths,seatColumns} from './OfficeInterior'
import {RedScarf} from '../classroom/RedScarf'

function Label({lines,width,height,ink,paper}:{lines:string[],width:number,height:number,ink:string,paper:string}){
  const label=lines.join('\n')
  const texture=useMemo(()=>{
    const c=document.createElement('canvas');c.width=1024;c.height=Math.round(1024*height/width)
    const ctx=c.getContext('2d')!;ctx.fillStyle=paper;ctx.fillRect(0,0,c.width,c.height)
    const rows=label.split('\n');ctx.fillStyle=ink;ctx.textBaseline='middle';ctx.textAlign='center'
    rows.forEach((row,i)=>{ctx.font=`500 ${Math.round(c.height/rows.length*.54)}px "Microsoft YaHei", sans-serif`;ctx.fillText(row,512,c.height*(i+.5)/rows.length,940)})
    const map=new CanvasTexture(c);map.colorSpace=SRGBColorSpace;return map
  },[label,width,height,ink,paper])
  useEffect(()=>()=>texture.dispose(),[texture])
  return <mesh><planeGeometry args={[width,height]}/><meshStandardMaterial map={texture}/></mesh>
}
function Worker(){
  const {scene}=useLoader(GLTFLoader,new URL('../assets/people/office-kanshan.glb',import.meta.url).href)
  const mesh=scene.children[0] as Mesh
  return <mesh geometry={mesh.geometry} material={mesh.material} castShadow receiveShadow/>
}
function Colleague({column,row,look}:{column:number,row:number,look:'cap'|'headset'|'plain'}){
  const face=deskSide(row,column)
  return <group position={[seatColumns[column]-.09,.31,rowDepths[row]+face*.80]} rotation-y={face===1?Math.PI+.12:-.14} scale={look==='cap' ? .95 : .99}>
    <Worker/>
    {look==='cap'&&<group position={[0,1.005,-.021]} rotation-z={-.10}>
      <mesh scale={[.238,.145,.224]}><sphereGeometry args={[1,28,16]}/><meshStandardMaterial color="#818e88"/></mesh>
      <mesh><cylinderGeometry args={[.232,.239,.052,32]}/><meshStandardMaterial color="#697974"/></mesh>
    </group>}
    {look==='headset'&&<group position={[0,.89,-.025]}>
      <mesh><torusGeometry args={[.235,.023,10,32,Math.PI]}/><meshStandardMaterial color="#4e5860"/></mesh>
      {[-.232,.232].map(x=><mesh key={x} position-x={x} scale={[.048,.088,.073]}><sphereGeometry/><meshStandardMaterial color="#68747e"/></mesh>)}
    </group>}
  </group>
}
function Room({onChat,looking}:{onChat:()=>void,looking:boolean}){
  const companion=useRef<Group>(null)
  const {camera}=useThree()
  useFrame((_,dt)=>{
    const g=companion.current
    if(!g)return
    // 走过去时回头看向镜头；回到默认视角再转回去
    const goal=looking?Math.atan2(camera.position.x-companionSeat.x,camera.position.z-companionSeat.z):2.84
    let diff=goal-g.rotation.y
    diff=Math.atan2(Math.sin(diff),Math.cos(diff))
    g.rotation.y+=diff*Math.min(1,dt*3.4)
  })
  return <>
    <OfficeInterior/>
    <Colleague row={0} column={1} look="headset"/>
    <Colleague row={0} column={2} look="cap"/>
    <Colleague row={1} column={0} look="plain"/>
    <Colleague row={1} column={3} look="headset"/>
    <group ref={companion} position={[companionSeat.x,.402,companionSeat.z]} rotation-y={2.84} onClick={e=>{if(e.delta<5){e.stopPropagation();onChat()}}}>
      <Worker/>
      <group position={[0,.047,-.066]} rotation-y={Math.PI-.1} scale={[1.98,1.45,2]}><RedScarf yarnColor="#884b51"/></group>
    </group>
    <group position={[.40,.80,-.32]} rotation-y={-.16}>
      <mesh><boxGeometry args={[.155,.112,.012]}/><meshStandardMaterial color="#7b6a53"/></mesh>
      <mesh position-z={.007}><planeGeometry args={[.132,.09]}/><meshStandardMaterial color="#efe7d4"/></mesh>
      <group position-z={.011}><Label lines={['2016 · 高三(2)班','纸条还留着']} width={.126} height={.084} ink="#3c4a52" paper="#efe7d4"/></group>
      <mesh position-y={-.072} rotation-x={.55}><boxGeometry args={[.018,.075,.012]}/><meshStandardMaterial color="#6d5c46"/></mesh>
    </group>
    <group position={[.67,.808,-.28]} rotation-x={-.12}>
      <mesh><boxGeometry args={[.34,.104,.022]}/><meshStandardMaterial color="#8c989e" metalness={.36} roughness={.4}/></mesh>
      <group position-z={.012}><Label lines={['刘 看 山']} width={.325} height={.091} ink="#34474f" paper="#e2e6e5"/></group>
    </group>
  </>
}
function OfficeCamera({mode}:{mode:'idle'|'approach'|'chat'}){
  const {camera,gl,size,invalidate}=useThree()
  const controlsRef=useRef<OrbitControls|null>(null)
  const homePos=useRef(new Vector3())
  const homeTarget=useRef(new Vector3())
  const blend=useRef(0)
  const chatPos=useMemo(()=>new Vector3(companionSeat.x+.30,1.42,companionSeat.z+1.42),[])
  const chatTarget=useMemo(()=>new Vector3(companionSeat.x,1.02,companionSeat.z),[])
  useFrame((_,dt)=>{
    const controls=controlsRef.current
    if(!controls)return
    const goal=mode==='idle'?0:1
    const step=dt/1.1
    blend.current+=Math.sign(goal-blend.current)*Math.min(Math.abs(goal-blend.current),step)
    const t=blend.current*blend.current*(3-2*blend.current)
    camera.position.lerpVectors(homePos.current,chatPos,t)
    controls.target.lerpVectors(homeTarget.current,chatTarget,t)
    camera.lookAt(controls.target)
    controls.enabled=t<=0.001
    invalidate()
  })
  useLayoutEffect(()=>{
    const lens=camera as PerspectiveCamera
    const portrait=size.width<size.height
    lens.position.set(portrait ? .69 : .82,1.73,portrait?3.30:2.48)
    lens.fov=portrait?51:43;lens.updateProjectionMatrix()
    const controls=new OrbitControls(lens,gl.domElement);controls.target.set(portrait ? -.35 : -.22,1.25,-1.12)
    controls.enablePan=false;controls.minDistance=1.95;controls.maxDistance=5.3
    controls.minAzimuthAngle=-.65;controls.maxAzimuthAngle=.80;controls.minPolarAngle=1.03;controls.maxPolarAngle=1.54
    const redraw=()=>invalidate()
    controls.update();controls.addEventListener('change',redraw);invalidate()
    controlsRef.current=controls
    homePos.current.copy(lens.position)
    homeTarget.current.copy(controls.target)
    return ()=>{controlsRef.current=null;controls.removeEventListener('change',redraw);controls.dispose()}
  },[camera,gl,size.width,size.height,invalidate])
  return null
}
export default function Office(){
  const [chatting,setChatting]=useState(()=>new URLSearchParams(location.search).get('chat')==='1')
  const [phase,setPhase]=useState<'idle'|'approach'|'chat'>('idle')
  const approachTimer=useRef<number|undefined>(undefined)
  function startChat(){
    if(phase==='chat')return
    setPhase('approach')
    window.clearTimeout(approachTimer.current)
    approachTimer.current=window.setTimeout(()=>{setPhase('chat');setChatting(true)},1150)
  }
  function endChat(){
    window.clearTimeout(approachTimer.current)
    setChatting(false);setPhase('idle')
  }
  const [opening]=useState(()=>officeOpening(readMemory()))
  useEffect(()=>{remember({lastVisit:'office'})},[])
  const [game,setGame]=useState<'none'|'whack'|'tidy'>('none')
  return <main className="office-world"><section className="scene" aria-label="共享办公室">
    <Canvas shadows={{type:VSMShadowMap}} dpr={[1,1.5]} frameloop="demand" camera={{near:.04,far:90}}>
      <color attach="background" args={['#dde6ec']}/><fog attach="fog" args={['#dce6ed',6,39]}/>
      <hemisphereLight args={['#f0f6ff','#a3abb2',2.05]}/>
      <directionalLight position={[4.3,4.8,3.2]} intensity={1.68} color="#f4f8fe" castShadow shadow-mapSize={[2048,2048]}
        shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8}
        shadow-normalBias={.012} shadow-bias={-.00015} shadow-radius={6} shadow-blurSamples={8}/>
      <Suspense fallback={null}><Room onChat={startChat} looking={phase!=='idle'}/></Suspense><OfficeCamera mode={phase}/>
    </Canvas></section><header><span>刘看山的平行世界</span><h1>共享办公室</h1></header>
    <footer><div className="caption"><strong>刘看山的工位</strong><span>拖动环顾 · 滚轮拉近</span></div><nav>
      <button className="office-chat" onClick={startChat}>和刘看山聊天</button>
      <button className="office-game-entry" onClick={()=>setGame('whack')}>老板来了</button>
      <button className="office-game-entry" onClick={()=>setGame('tidy')}>收拾工位</button>
      <button className="office-link" onClick={()=>travel('classroom')}>回到教室</button></nav></footer>
    {game==='whack'&&<OfficeWhack onClose={()=>setGame('none')}/>}
    {game==='tidy'&&<OfficeTidy onClose={()=>setGame('none')}/>}
    {chatting&&<ClassroomChat apiScene="office" opening={opening} reply={officeReply} context="办公室" onEnd={endChat}/>}
    <SceneTravel/>
  </main>
}

const officeReply:ReplyProvider=async history=>{
  const memory=readMemory()
  const turns=history.filter(m=>m.role==='user')
  const line=turns.at(-1)?.text??''
  if(/纸条|高中|十年|同桌/.test(line))return memory.noteBacks>0?'那张纸条啊……你扔回来的时候我还愣了一下。现在夹在笔记本最后一页，搬家也没丢。':'那张纸条我还留着呢。要不是它，我大概不会记得高中最后一节是什么课。'
  if(/同事|耳机|帽子/.test(line))return '窗边戴帽子的那位在对排期。戴耳机的那位嘛，我一般挥挥爪，等他看见我。'
  if(/休息|累|咖啡|茶/.test(line))return '刚好，我也想歇五分钟。茶水间还有乌龙，你想来一杯吗？'
  if(/工作|忙|上班|开会/.test(line))return '上午那场会终于开完啦。我在把大家说好的事记下来，免得明天再开一次。'
  return turns.length%2===1?'嗯，我听着呢。你坐近点，隔壁还在赶稿。':'这样啊。你接着说，我先把电脑合上。'
}
