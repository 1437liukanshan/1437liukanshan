import { useMemo } from 'react'
import { BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Vector3 } from 'three'

type Point=[number,number,number]
type Look='round'|'browline'|'cap'|'knit'|'part'|'bun'|'tuft'|'clip'|'plain'
type Student={row:number,col:number,turn:number,scale:number,fur:string,look:Look}

// Fixed identities keep accessories, coat colour and chair together on every visit.
export const students:Student[]=[
  {row:1,col:2,turn:4,scale:.97,fur:'#dfc9af',look:'part'},
  {row:1,col:6,turn:-8,scale:1.01,fur:'#e2ddd1',look:'round'},
  {row:2,col:4,turn:7,scale:.96,fur:'#d5c4b1',look:'cap'},
  {row:2,col:8,turn:8,scale:.98,fur:'#e1d6c6',look:'browline'},
  {row:3,col:4,turn:-6,scale:.97,fur:'#e6e0d5',look:'bun'},
  {row:3,col:7,turn:4,scale:.95,fur:'#decebb',look:'knit'},
  {row:4,col:3,turn:7,scale:1.01,fur:'#c9b8a5',look:'plain'},
  {row:4,col:7,turn:5,scale:.95,fur:'#eee9de',look:'clip'},
  {row:5,col:6,turn:-6,scale:.98,fur:'#dcd5c7',look:'tuft'}
]

function line(points:Point[],radius:number,color:string,loop=false){
  const path=new CatmullRomCurve3(points.map(p=>new Vector3(...p)),loop)
  return <mesh castShadow><tubeGeometry args={[path,loop?40:18,radius,7,loop]}/>
    <meshStandardMaterial color={color} roughness={.67}/></mesh>
}

function Glasses({round}:{round:boolean}){
  const frame=round?'#5b5149':'#39434b'
  function rim(s:number,angle:number):Point{
    const x=Math.cos(angle),y=Math.sin(angle)
    const lensX=round?x:Math.sign(x)*Math.abs(x)**.65
    const lensY=round?y:Math.sign(y)*Math.abs(y)**.68
    return [s*(.166+.038*lensX),.624+.036*lensY,-.190+.033*lensX]
  }
  return <group>{[-1,1].map(s=><group key={s}>
    {line(Array.from({length:24},(_,i)=>rim(s,i*Math.PI/12)),.0039,frame,true)}
    {!round&&line(Array.from({length:10},(_,i)=>rim(s,.22+i*.30)),.006,frame)}
    {line([rim(s,0),[s*.199,.631,-.086],[s*.202,.633,-.018],[s*.201,.617,.004]],.0038,frame)}
  </group>)}
    {line([rim(-1,2.5),[-.078,.665,-.225],[0,.680,-.242],[.078,.665,-.225],rim(1,2.5)],.0035,frame)}
  </group>
}

type Cover='cap'|'knit'|'part'|'bun'|'clip'
// Wrap the fabric or hair around the crown. The hairline rises over the muzzle
// and falls at the nape. Colour and relief follow the same knit ribs or parting.
function crown(style:Cover){
  const positions:number[]=[], colors:number[]=[], indices:number[]=[]
  const cap=style==='cap', knit=style==='knit', hair=!cap&&!knit
  const base=new Color(cap?'#758278':knit?'#777986':style==='clip'?'#746659':style==='bun'?'#544a44':'#61524a')
  const cols=96, rows=32
  for(let j=0;j<=rows;j++) for(let i=0;i<cols;i++){
    const u=i/cols*2*Math.PI,t=j/rows,side=Math.sin(u),front=Math.cos(u)
    const sweep=u+.65*(1-t)
    const limit=hair?1.57-.57*front+.13*side+.065*Math.sin(9*u+.7):1.61+.08*front
    const a=.005+t*limit, rib=(1+Math.cos((hair?22:36)*sweep))*.5
    const band=knit&&t>.72
    const radius=1+(knit?.014:hair?.012:0)*rib+(band?.05:0)
    const w=hair?.212:cap?.175:.179, d=hair?.170:cap?.151:.152
    const y=hair?.566+.222*Math.cos(a):cap?.702+.094*Math.cos(a):.69+.122*Math.cos(a)
    positions.push(w*radius*Math.sin(a)*side,y,-d*radius*Math.sin(a)*front+(hair?0:.003))
    const shade=hair?.84+.16*rib:knit?.80+.20*rib:1-.12*Math.pow(.5+.5*Math.cos(6*u),36)
    colors.push(base.r*shade,base.g*shade,base.b*shade)
    if(j<rows){
      const p=j*cols+i,q=j*cols+(i+1)%cols
      indices.push(p,q,p+cols,q,q+cols,p+cols)
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  g.setAttribute('color',new Float32BufferAttribute(colors,3))
  g.setIndex(indices);g.computeVertexNormals()
  return g
}

function Crown({style}:{style:Cover}){
  const geometry=useMemo(()=>crown(style),[style])
  return <group>
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors side={DoubleSide} roughness={.93}/>
    </mesh>
    {style==='cap'&&<mesh position={[0,.698,-.133]} scale={[.128,.012,.10]} rotation-x={-.10} castShadow>
      <sphereGeometry args={[1,36,12]}/><meshStandardMaterial color="#657567" roughness={.93}/>
    </mesh>}
    {style==='bun'&&<group position={[0,.614,.174]}>
      <mesh scale={[.081,.071,.060]} castShadow><sphereGeometry args={[1,24,16]}/>
        <meshStandardMaterial color="#50463e" roughness={.92}/></mesh>
      {line([[-.056,.043,.012],[-.025,.024,.052],[.022,-.003,.058],[.063,-.022,.023]],.004,'#66574b')}
    </group>}
    {style==='clip'&&[0,.018].map(o=><group key={o}>
      {line([[.191,.671+o,-.040],[.201,.655+o,-.004],[.198,.641+o,.030]],.005,'#ac9470')}
    </group>)}
  </group>
}

function Forelock(){
  return <group>{[-1,0,1].map((k)=><mesh key={k} position={[k*.028,.778+.009*k,-.010+k*.012]}
    rotation={[.50,0,-.71+k*.16]} scale={[.024,.073,.030]} castShadow>
    <sphereGeometry args={[1,22,16]}/><meshStandardMaterial color={k===1?'#746255':'#685a51'} roughness={.92}/>
  </mesh>)}</group>
}

export function ClassmateLook({look}:{look:Look}){
  if(look==='plain')return null
  if(look==='round'||look==='browline')return <Glasses round={look==='round'}/>
  if(look==='tuft')return <Forelock/>
  return <Crown style={look}/>
}
