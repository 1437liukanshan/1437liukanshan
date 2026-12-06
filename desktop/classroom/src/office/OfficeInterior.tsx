import {drawRooftopFilm} from './rooftopFilm'
import {useLayoutEffect,useMemo} from 'react'
import {useLoader,useThree} from '@react-three/fiber'
import {Texture,TextureLoader} from 'three'
import {BoxGeometry,BufferGeometry,CanvasTexture,CylinderGeometry,DoubleSide,Euler,Group,Mesh,MeshBasicMaterial,MeshStandardMaterial,Quaternion,RepeatWrapping,SphereGeometry,SRGBColorSpace,Vector3} from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

type Point=[number,number,number]
export const rowDepths=[-3.4,-6.5]
export const seatColumns=[-2.68,-.89,.89,2.68]
export const deskSide=(row:number,column:number)=>row===1&&column===0?-1:1
export const companionSeat={x:-.23,z:.73}
const top=.752

function painted(width:number,height:number,draw:(ctx:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  draw(canvas.getContext('2d')!)
  const texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  return texture
}

function makeInterior(skyline:Texture){
  const root=new Group()
  const materials=new Map<string,MeshStandardMaterial|MeshBasicMaterial>()
  function surface(color:string){
    if(!materials.has(color))materials.set(color,new MeshStandardMaterial({color,roughness:.68}))
    return materials.get(color)!
  }
  const carpet=painted(256,256,ctx=>{
    const data=ctx.createImageData(256,256)
    let seed=721
    for(let y=0;y<256;y++)for(let x=0;x<256;x++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const weave=(seed/4294967296-.5)*21+Math.sin((x+y%2)*Math.PI*.5)*3
      const i=(y*256+x)*4
      data.data.set([100+weave,111+weave,118+weave,255],i)
    }
    ctx.putImageData(data,0,0)
  })
  carpet.wrapS=carpet.wrapT=RepeatWrapping;carpet.repeat.set(17,24)
  materials.set('carpet',new MeshStandardMaterial({map:carpet,roughness:1}))
  const felt=painted(128,128,ctx=>{
    const pixels=ctx.createImageData(128,128)
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
      const grain=Math.sin(x*1.52+y%2)*4+Math.cos(y*1.57)*4
      pixels.data.set([170+grain,184+grain,192+grain,255],4*(y*128+x))
    }
    ctx.putImageData(pixels,0,0)
  })
  felt.wrapS=felt.wrapT=RepeatWrapping;felt.repeat.set(4,1)
  materials.set('felt',new MeshStandardMaterial({map:felt,roughness:1}))
  materials.set('skyline',new MeshBasicMaterial({map:skyline,fog:false}))
  materials.set('light',new MeshBasicMaterial({color:'#f9fcff'}))
  materials.set('glass',new MeshBasicMaterial({color:'#cde0e5',transparent:true,opacity:.09,depthWrite:false,side:DoubleSide}))
  const screen=painted(512,300,ctx=>{
    ctx.fillStyle='#e6ecee';ctx.fillRect(0,0,512,300)
    ctx.fillStyle='#cedbdf';ctx.fillRect(0,0,512,22)
    ctx.fillStyle='#647e8c';ctx.fillRect(0,22,72,278)
    ctx.fillStyle='#fbfcfa';ctx.fillRect(90,40,397,238)
    ctx.fillStyle='#667f88';ctx.fillRect(112,62,124,6)
    for(let i=0;i<8;i++){
      ctx.fillStyle=i%2?'#cbd4d6':'#b4c5c9';ctx.fillRect(112,90+i*19,142-(i%3)*23,3)
      ctx.fillStyle='#aabfc4';ctx.fillRect(300,90+i*19,(i*31)%120+18,6)
    }
  })
  materials.set('screen',new MeshBasicMaterial({map:screen}))
  const schedule=painted(720,400,ctx=>{
    ctx.fillStyle='#f0f3f4';ctx.fillRect(0,0,720,400)
    ctx.fillStyle='#4e656f';ctx.fillRect(0,0,720,38)
    ctx.font='18px "Microsoft YaHei", sans-serif';ctx.fillStyle='#eff4f4';ctx.fillText('工作台',23,26)
    ctx.fillStyle='#fff';ctx.fillRect(22,52,676,326)
    ctx.fillStyle='#354b56';ctx.font='bold 28px "Microsoft YaHei", sans-serif';ctx.fillText('本周工作安排',46,99)
    ctx.font='16px "Microsoft YaHei", sans-serif'
    const days=['周一','周二','周三','周四','周五']
    days.forEach((day,i)=>ctx.fillText(day,241+88*i,144))
    const tasks=['整理会议纪要','核对项目进度','更新周报','小组讨论']
    tasks.forEach((task,i)=>{
      const y=178+47*i
      ctx.fillStyle='#586b74';ctx.fillText(task,47,y+12)
      ctx.fillStyle='#e7ecef';ctx.fillRect(46,y+25,618,1)
      ctx.fillStyle=['#b6c8cf','#a7bbb9','#c7cdd6','#b7c6ca'][i]
      ctx.fillRect(235+i*88,y-6,i===2?79:139,21)
    })
  })
  const filmWidth=320,filmHeight=180
  const film=painted(filmWidth*2,filmHeight*2,ctx=>{
    ctx.drawImage(schedule.image,0,0,ctx.canvas.width,ctx.canvas.height)
  })
  const filmContext=film.image.getContext('2d') as CanvasRenderingContext2D
  materials.set('film',new MeshBasicMaterial({map:film,toneMapped:false}))
  function updateFilm(seconds:number){
    filmContext.save()
    filmContext.translate(filmWidth,filmHeight)
    filmContext.beginPath()
    filmContext.rect(0,0,filmWidth,filmHeight)
    filmContext.clip()
    drawRooftopFilm(filmContext,seconds)
    filmContext.restore()
    film.needsUpdate=true
  }
  updateFilm(0)
  materials.set('schedule',new MeshBasicMaterial({map:schedule}))
  const shadow=painted(128,128,ctx=>{
    const glow=ctx.createRadialGradient(64,64,6,64,64,64)
    glow.addColorStop(0,'rgba(26,38,49,.38)');glow.addColorStop(.58,'rgba(33,45,54,.23)');glow.addColorStop(1,'rgba(33,45,54,0)')
    ctx.fillStyle=glow;ctx.fillRect(0,0,128,128)
  })
  materials.set('contact',new MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false}))
  const batches=new Map<string,BufferGeometry[]>()
  function part(g:BufferGeometry,at:Point,color:string,rotation:Point=[0,0,0]){
    const geometry=g.index?g.toNonIndexed():g
    if(geometry!==g)g.dispose()
    geometry.rotateX(rotation[0]);geometry.rotateY(rotation[1]);geometry.rotateZ(rotation[2])
    geometry.translate(...at)
    if(!batches.has(color))batches.set(color,[])
    batches.get(color)!.push(geometry)
  }
  function box(at:Point,size:Point,color:string,radius=0,rotation:Point=[0,0,0]){
    part(radius?new RoundedBoxGeometry(...size,2,radius):new BoxGeometry(...size),at,color,rotation)
  }
  function oval(at:Point,size:Point,color:string,rot:Point=[0,0,0]){
    part(new SphereGeometry(1,16,12).scale(...size),at,color,rot)
  }
  function cylinder(at:Point,rTop:number,rBottom:number,h:number,color:string){
    part(new CylinderGeometry(rTop,rBottom,h,24),at,color)
  }
  function rod(from:Point,to:Point,r:number,color:string){
    const a=new Vector3(...from),b=new Vector3(...to),axis=b.clone().sub(a)
    const geom=new CylinderGeometry(r,r,axis.length(),10)
    geom.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),axis.normalize()))
    part(geom,a.lerp(b,.5).toArray() as Point,color)
  }
  function contact(x:number,y:number,z:number,w:number,d:number){
    box([x,y,z],[w,.0002,d],'contact')
  }
  function chair(x:number,z:number,facing:number,seatDepth=.46){
    const fabric='#424b53',base='#373e45'
    contact(x,.003,z,.94,.86)
    cylinder([x,.24,z],.032,.039,.37,'#858e92')
    for(let i=0;i<5;i++){
      const a=i*Math.PI*.4,ex=x+.265*Math.cos(a),ez=z+.265*Math.sin(a)
      rod([x,.13,z],[ex,.073,ez],.018,base);oval([ex,.045,ez],[.039,.042,.031],base)
    }
    box([x,.442,z],[.53,.078,seatDepth],fabric,.036)
    box([x,.708,z-seatDepth*.5*facing],[.518,.51,.057],fabric,.028,[-.085*facing,0,0])
    for(const s of [-1,1]){
      box([x+s*.262,.52,z],[.025,.18,.025],base)
      box([x+s*.263,.611,z+.025*facing],[.049,.032,.21],base,.014)
    }
  }
  function lamp(x:number,z:number,sign:number){
    cylinder([x,top+.014,z],.084,.090,.025,'#d7dada')
    const joint:Point=[x+.055*sign,top+.23,z-.018],hinge:Point=[x-.12*sign,top+.39,z-.028]
    for(const off of [-.009,.009]){
      rod([x+off,top+.027,z],[joint[0]+off,joint[1],joint[2]],.006,'#aeb6b8')
      rod([joint[0]+off,joint[1],joint[2]],[hinge[0]+off,hinge[1],hinge[2]],.005,'#bec4c5')
    }
    oval(joint,[.018,.018,.018],'#9ea9ac')
    part(new CylinderGeometry(.036,.079,.088,26),[hinge[0],hinge[1]-.033,z-.027],'#e3e6e5',[0,0,-.18*sign])
  }
  function plant(x:number,y:number,z:number,scale:number){
    cylinder([x,y+.065*scale,z],.071*scale,.055*scale,.13*scale,'#daded9')
    cylinder([x,y+.131*scale,z],.061*scale,.06*scale,.003,'#55574c')
    for(let i=0;i<10;i++){
      const a=i*2.40,h=(.13+.045*Math.sin(i*3))*scale,r=(.07+.02*Math.cos(i))*scale
      const end:Point=[x+r*Math.sin(a),y+.13*scale+h,z+r*Math.cos(a)]
      rod([x,y+.13*scale,z],end,.0026*scale,'#6a796b')
      const leaf=new SphereGeometry(1,10,8).scale(.025*scale,.072*scale,.008*scale)
      leaf.applyQuaternion(new Quaternion().setFromEuler(new Euler(.73,a,0,'YXZ')))
      part(leaf,end,i%3?'#73876e':'#526f63')
    }
  }
  function monitor(x:number,z:number,face:number,companion=false,watchingFilm=false){
    const width=companion ? .82 : watchingFilm ? .76 : .624,height=width*9/16
    const y=top+.14+height/2
    contact(x,top+.001,z,.45,.25)
    box([x,top+.015,z],[.26,.024,.15],'#c4cbcc',.009)
    box([x,top+.12,z-.049*face],[.052,.22,.039],'#a6afb2',.008)
    box([x,y,z],[width,height,.032],'#41494e',.014)
    box([x,y,z+.017*face],[width-.021,height-.022,.002],companion?'schedule':watchingFilm?'film':'screen')
    box([x,y,z-.0165*face],[width-.024,height-.022,.013],'#849096',.006)
    for(let i=0;i<5;i++)box([x+.19,top+.24+i*.012,z-.024*face],[.074,.003,.002],'#727e83')
    box([x,top+.265,z-.029*face],[.08,.1,.014],'#a9b3b7',.006)
  }
  function keyboard(x:number,z:number){
    box([x,top+.012,z],[.36,.018,.117],'#d0d6d7',.007)
    for(let j=0;j<4;j++)for(let i=0;i<13;i++)
      box([x-.161+i*.0266,top+.022,z-.039+j*.026],[.021,.003,.018],'#eff1ef')
    oval([x+.246,top+.021,z+.011],[.031,.022,.049],'#c3cbcd')
  }
  function drawer(x:number,z:number){
    contact(x,.002,z,.74,.79)
    box([x,.316,z],[.41,.57,.52],'#c4cbcc',.011)
    for(let i=0;i<3;i++){
      box([x,.15+i*.17,z+.263],[.391,.16,.012],'#d5dbdc',.003)
      box([x,.205+i*.17,z+.272],[.104,.011,.012],'#79868b')
    }
  }
  function bench(x:number,z:number,width:number,depth:number){
    box([x,.728,z],[width,.048,depth],'#e7e8e4',.015)
    box([x,.677,z],[width-.16,.052,depth-.18],'#bbc3c4')
    for(const s of [-1,1])for(const t of [-1,1]){
      box([x+s*(width/2-.085),.35,z+t*(depth/2-.08)],[.052,.70,.052],'#c3cbcc',.005)
    }
  }

  box([0,-.044,-2.9],[10,.088,13.2],'carpet')
  box([0,3.24,-2.9],[10,.12,13.2],'#d5dddd')
  for(const z of [2.2,-.35,-2.9,-5.45,-8]){
    for(const x of [-2.45,.05,2.55]){
      box([x,3.166,z],[1.45,.035,.17],'#b5c0c4',.014)
      box([x,3.143,z],[1.41,.013,.136],'light',.005)
    }
    box([0,3.176,z-.8],[9.95,.005,.012],'#c1cbcd')
    for(let slat=0;slat<5;slat++)box([1.26,3.174,z+.38+slat*.021],[.46,.007,.009],'#9faeb4')
  }
  // Curtain wall along the right side and across the far end.
  for(let i=0;i<=6;i++){
    const z=3.55-i*2.17
    box([4.86,1.6,z],[.098,3.2,.062],'#a7b8bd')
  }
  for(let i=0;i<=5;i++)box([-4.85+i*1.94,1.6,-9.32],[.069,3.2,.11],'#acbcc1')
  for(const y of [.18,2.98]){
    box([4.86,y,-2.9],[.13,.072,13],'#afbdc1')
    box([0,y,-9.32],[9.78,.073,.13],'#afbdc1')
  }
  box([4.88,1.59,-2.9],[.012,3.16,12.95],'glass')
  box([0,1.59,-9.35],[9.75,3.16,.012],'glass')
  for(const z of [-8.96,-2.72,3.52])box([4.72,1.60,z],[.33,3.20,.36],'#d3dcde')
  box([-4.74,1.60,-2.9],[.09,3.2,13],'#b4c0c4')
  for(let i=0;i<6;i++){
    const z=-8.14+2.15*i
    box([-4.665,1.63,z],[.045,2.93,2.06],'#82989f')
    box([-4.634,1.67,z],[.018,2.65,1.99],'#a4b7be')
    box([-4.61,1.1,z],[.01,.024,2.02],'#d6dfe2')
  }
  // Distant photographic skyline, separated from the modelled frames for parallax.
  box([0,1.45,-14],[24,5.7,.02],'skyline')
  box([10.7,1.35,-3.8],[26,5.6,.02],'skyline',0,[0,-Math.PI/2,0])
  for(const [r,z] of rowDepths.entries()){
    for(const x of [-1.785,1.785])bench(x,z,3.54,1.22)
    for(const [i,x] of seatColumns.entries()){
      const face=deskSide(r,i)
      box([x,top+.148,z],[1.63,.29,.045],'felt',.019)
      const watchingFilm=r===0&&i===2
      const monitorX=x+(watchingFilm ? .48 : -.12)
      monitor(monitorX,z+face*.18,face,false,watchingFilm);keyboard(x-.1,z+face*.43)
      chair(x-.09,z+face*.86,-face);drawer(x+.54,z+face*.30)
      if(i%2===r)lamp(x+(watchingFilm ? -.57 : .57),z+.19,1)
      else plant(x-.6,top,z+.18,.84)
    }
  }
  bench(.05,0,3.18,1.02)
  drawer(-1.13,-.08);chair(companionSeat.x,companionSeat.z+.13,-1,.66)
  monitor(.24,-.15,1,true);keyboard(.015,.28)
  box([-.12,top+.12,-.39],[2.44,.23,.044],'felt',.019)
  lamp(-1.12,.04,-1);plant(.83,top,-.17,1)
  // An open memo pad, its binding and a pen on the near edge.
  box([.45,top+.013,.28],[.32,.022,.235],'#859498',.006,[0,-.16,0])
  box([.45,top+.026,.28],[.308,.009,.227],'#e0e2dc',.003,[0,-.16,0])
  rod([.34,top+.04,.27],[.5,top+.04,.33],.005,'#555d62')
  cylinder([.72,top+.058,.21],.048,.044,.116,'#bcc8c9')
  cylinder([.72,top+.117,.21],.041,.041,.002,'#665d54')
  plant(3.95,0,-8.28,3.7)
  for(const [key,list] of batches){
    const geometry=mergeGeometries(list)!
    const mesh=new Mesh(geometry,surface(key))
    mesh.castShadow=!['carpet','skyline','glass','contact','light','#d5dddd','#b5c0c4','#9faeb4','#c1cbcd'].includes(key)
    mesh.receiveShadow=mesh.castShadow||key==='carpet'
    root.add(mesh)
    for(const g of list)g.dispose()
  }
  return {root,updateFilm,dispose(){
    for(const m of root.children)(m as Mesh).geometry.dispose()
    for(const m of materials.values())m.dispose()
    for(const tex of [carpet,felt,screen,film,schedule,shadow])tex.dispose()
  }}
}

export function OfficeInterior(){
  const skyline=useLoader(TextureLoader,new URL('../assets/realism/office-skyline.jpg',import.meta.url).href)
  skyline.colorSpace=SRGBColorSpace
  const interior=useMemo(()=>makeInterior(skyline),[skyline])
  const invalidate=useThree(state=>state.invalidate)
  useLayoutEffect(()=>{
    const start=performance.now()
    const timer=window.setInterval(()=>{
      if(document.hidden)return
      interior.updateFilm((performance.now()-start)/1000)
      invalidate()
    },1000/18)
    return ()=>window.clearInterval(timer)
  },[interior,invalidate])
  useLayoutEffect(()=>()=>interior.dispose(),[interior])
  return <primitive object={interior.root}/>
}
