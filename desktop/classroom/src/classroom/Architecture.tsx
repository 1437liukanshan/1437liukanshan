import { room } from './layout'
import { CorridorDoors } from './CorridorDoors'
import type { MeshStandardMaterial } from 'three'
import { mapSurface, useArchitecturalFinishes, type Dimensions, type Finish } from './architecturalFinishes'

type Part = { position: Dimensions, size: Dimensions, color: string, finish?: Finish }

const plaster = '#ffffff', trim = '#d2d1c7', joinery = '#a7ada9'
const halfD = room.depth / 2
const { width, depth, height, wall, sill, lintel, leftX, rightX, centerX } = room

// Make solid segments between openings so light and sightlines go through them.
function side(x: number, z0: number, z1: number, y0: number, y1: number, color = plaster) {
  return { position: [x, (y0+y1)/2, (z0+z1)/2], size: [wall, y1-y0, z1-z0], color, finish:'wall' } as Part
}
function windowWall(): Part[] {
  const x = leftX
  const parts = [side(x,-halfD,halfD,0,sill), side(x,-halfD,halfD,lintel,height)]
  let previous = -halfD
  for (const [a,b] of room.windows) {
    const center = (a+b)/2
    parts.push(side(x,previous,a,sill,lintel))
    parts.push({ position:[x+0.05,sill,center], size:[0.32,0.07,b-a+0.12],color:trim,finish:'stone' })
    for (const z of [a, a+(b-a)/3, a+2*(b-a)/3, b])
      parts.push({position:[x, (sill+lintel)/2, z],size:[0.095,lintel-sill,0.047],color:joinery,finish:'metal'})
    for (const y of [sill+0.04,2.47,lintel-0.035])
      parts.push({position:[x,y,center],size:[0.095,0.047,b-a],color:joinery,finish:'metal'})
    previous = b
  }
  parts.push(side(x,previous,halfD,sill,lintel))
  return parts
}

const shell: Part[] = [
  ...windowWall(),
  {position:[centerX,height+0.08,0],size:[width+wall,wall,depth+wall],color:'#ffffff',finish:'plaster'},
  {position:[centerX,height/2,-halfD],size:[width,height,wall],color:plaster,finish:'wall'},
  {position:[centerX,height/2,halfD],size:[width,height,wall],color:plaster,finish:'wall'},
  {position:[centerX,-0.08,0],size:[width+wall,0.16,depth+wall],color:'#ffffff',finish:'floor'},
  {position:[0,0.085,-halfD+0.85],size:[8.04,0.17,1.54],color:'#e1dfd2',finish:'stone'},
  {position:[0,0.68,-4.1],size:[1.26,1.02,0.54],color:'#f1e7d9',finish:'wood'},
  {position:[0,1.21,-4.1],size:[1.4,0.065,0.63],color:'#ffffff',finish:'wood'},
  {position:[0,room.board.centerY,-halfD+0.115],size:[room.board.width+0.1,room.board.height+0.1,0.08],color:'#9eaaa6',finish:'metal'},
  {position:[0,room.board.centerY,-halfD+0.161],size:[room.board.width,room.board.height,0.026],color:'#ffffff',finish:'board'},
  {position:[0,room.board.centerY-room.board.height/2-0.045,-halfD+0.192],size:[room.board.width+0.15,0.052,0.19],color:'#b0b3a7',finish:'metal'}
]
const openings = [
  {a:room.frontDoor.start,b:room.frontDoor.end,low:0,high:room.frontDoor.height},
  ...room.corridorWindows.map(([a,b])=>({a,b,low:1.05,high:2.77})),
  {a:room.rearDoor.start,b:room.rearDoor.end,low:0,high:room.rearDoor.height}
]
let cursor=-halfD
for(const {a,b,low,high} of openings) {
  shell.push(side(rightX,cursor,a,0,height),side(rightX,a,b,high,height))
  if(low>0) {
    shell.push(side(rightX,a,b,0,low))
    for(const z of [a,(a+b)/2,b]) shell.push({position:[rightX,(low+high)/2,z],size:[.085,high-low,.044],color:joinery,finish:'metal'})
    for(const y of [low+.03,high-.39,high-.02]) shell.push({position:[rightX,y,(a+b)/2],size:[.085,.042,b-a],color:joinery,finish:'metal'})
    shell.push({position:[rightX,low,(a+b)/2],size:[.27,.053,b-a+.09],color:trim,finish:'stone'})
  } else {
    for(const z of [a,b]) shell.push({position:[rightX,high/2,z],size:[.23,high,.085],color:'#c4ae93',finish:'wood'})
    shell.push({position:[rightX,high,(a+b)/2],size:[.23,.09,b-a+.08],color:'#c4ae93',finish:'wood'})
  }
  cursor=b
}
shell.push(side(rightX,cursor,halfD,0,height))
for(const [a,b] of [[-halfD-2.5,-halfD],[halfD,halfD+2.5]]) shell.push(side(rightX,a,b,0,height))
const outer=rightX+room.corridorWidth, hallCenter=(rightX+outer)/2
shell.push(
  {position:[hallCenter,-.09,0],size:[room.corridorWidth,.18,depth+5],color:'#e3ded3',finish:'stone'},
  {position:[hallCenter,height+.08,0],size:[room.corridorWidth,.16,depth+5],color:plaster,finish:'plaster'},
  {position:[outer,.43,0],size:[.15,.86,depth+5],color:plaster,finish:'wall'},
  {position:[outer,1.08,0],size:[.065,.055,depth+5],color:'#8c9790',finish:'metal'}
)
for(const z of [-6,-2,2,6]) shell.push({position:[outer,height/2,z],size:[.24,height,.28],color:plaster,finish:'wall'})
for(const z of [-5,-3,-1,1,3,5]) shell.push({position:[outer,.95,z],size:[.035,.23,.035],color:joinery,finish:'metal'})
for(const z of [-5.8,-2.2,1.45,5.1]) {
  shell.push({position:[hallCenter,height-.11,z],size:[room.corridorWidth,.22,.18],color:plaster,finish:'plaster'})
  shell.push({position:[hallCenter,height-.065,z+.87],size:[.15,.08,1.1],color:'#eae8dc',finish:'metal'})
}
for(let z=-7;z<7.5;z+=1.05)
  shell.push({position:[hallCenter,.001,z],size:[room.corridorWidth,.002,.008],color:'#a39b89'})
for (const z of [-4.74,-1.66,1.41,4.65])
  shell.push({position:[centerX,height-0.105,z],size:[width,0.21,0.19],color:'#f4f2e9',finish:'plaster'})
for(const [x,a,b] of [[leftX+.10,-halfD,halfD],[rightX-.10,-halfD,room.frontDoor.start],
  [rightX-.10,room.frontDoor.end,room.rearDoor.start],[rightX-.10,room.rearDoor.end,halfD]])
  shell.push({position:[x,.061,(a+b)/2],size:[.044,.122,b-a],color:'#9d9687'})
// Shallow floor joints supply a scale cue for the empty architectural study.
for (let x=-3.6;x<rightX;x+=.9) shell.push({position:[x,0.001,0],size:[0.009,0.002,depth],color:'#aaa292'})
for (let i=-5;i<=5;i++) shell.push({position:[centerX,0.001,i*0.9],size:[width,0.002,0.009],color:'#aaa292'})

// Diffuse sky bounce falls off away from the openings and at wall junctions.
// It affects indirect light only, so the sun can still illuminate a corner.
const shadeShell:MeshStandardMaterial['onBeforeCompile'] = shader=>{
  shader.vertexShader='varying vec3 shellPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nshellPoint = (modelMatrix * vec4(position,1.)).xyz;')
  shader.fragmentShader='varying vec3 shellPoint;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`
    #include <lights_fragment_end>
    vec3 p = shellPoint;
    float endWall = 5.1-abs(p.z), sideWall = min(p.x-(${leftX}),${rightX}-p.x);
    float ceiling = 3.55-p.y;
    float verticalSeam = max(endWall,sideWall);
    float floorSeam = max(min(endWall,sideWall),p.y);
    float ceilingSeam = max(min(endWall,sideWall),ceiling);
    float seam = clamp(min(verticalSeam,min(floorSeam,ceilingSeam)),0.,2.);
    float bounce = mix(.99,.72,smoothstep(-3.7,3.8,p.x));
    reflectedLight.indirectDiffuse *= bounce * (.65 + .35*smoothstep(.0,.43,seam));
  `)
}
export function Architecture() {
  const materials=useArchitecturalFinishes()
  return <group name="classroom-shell">{shell.map(({position,size,color,finish},index)=>(
    <mesh key={index} position={position} castShadow receiveShadow>
      <boxGeometry args={size} onUpdate={box=>{if(finish) mapSurface(box,position,size,finish)}}/>
      <meshStandardMaterial roughness={0.88} color={color} {...(finish && materials[finish])} onBeforeCompile={shadeShell}/>
    </mesh>
  ))}<CorridorDoors/></group>
}
