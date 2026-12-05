import { useMemo, useEffect } from 'react'
import { BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Vector3 } from 'three'

// A rolled collar and two folded ends, all in chair-local metres.
function knitScarf(yarnColor:string) {
  const positions:number[]=[], colors:number[]=[], indices:number[]=[]
  const yarn=new Color(yarnColor)
  function fabric(columns:number,rows:number,point:(u:number,v:number)=>number[],hem=false) {
    const base=positions.length/3
    for(let r=0;r<=rows;r++) for(let c=0;c<=columns;c++){
      const u=c/columns, v=r/rows
      positions.push(...point(u,v))
      const rib=.91+.09*Math.cos(2*Math.PI*u*(hem?8:32))
      const band=hem && (r===rows-3 || r===rows-5) ? .68 : 1
      colors.push(yarn.r*rib*band,yarn.g*rib*band,yarn.b*rib*band)
      if(c && r){
        const i=base+r*(columns+1)+c
        indices.push(i-columns-2,i-1,i,i-columns-2,i,i-columns-1)
      }
    }
  }
  fabric(96,20,(u,v)=>{
    const a=2*Math.PI*u, b=2*Math.PI*v
    const roll=.020*Math.cos(b)+.003*Math.cos(3*b+.6*Math.sin(a))
    return [( .155+roll)*Math.sin(a),.399+.038*Math.sin(b)+.012*Math.sin(a+.2),
      (.143+roll)*Math.cos(a)-.007]
  })
  function end(points:number[][],width:number){
    const path=new CatmullRomCurve3(points.map(p=>new Vector3(...p)))
    fabric(24,32,(u,v)=>{
      const p=path.getPoint(v), across=u-.5
      return [p.x+across*width*(.75+.25*v),p.y+.009*across*Math.sin(3*v),
        p.z+.006*Math.cos(across*7+.9*v)+.003*Math.cos(across*13-2*v)]
    },true)
  }
  end([[.055,.413,.131],[.07,.37,.146],[.092,.315,.126],[.120,.262,.111]],.059)
  end([[.048,.414,.136],[.047,.36,.153],[.032,.309,.150],[.018,.249,.153],[-.004,.208,.147]],.068)
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  g.setAttribute('color',new Float32BufferAttribute(colors,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function RedScarf({yarnColor='#c52433'}:{yarnColor?:string}={}){
  const scarf=useMemo(()=>knitScarf(yarnColor),[yarnColor])
  useEffect(()=>()=>scarf.dispose(),[scarf])
  return <mesh name="red-knitted-scarf" geometry={scarf} castShadow receiveShadow>
    <meshPhysicalMaterial vertexColors side={DoubleSide} roughness={.98} sheen={.5}
      sheenColor="#bd4145" sheenRoughness={.96}/>
  </mesh>
}
