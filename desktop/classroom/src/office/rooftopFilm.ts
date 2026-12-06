/** A silent rooftop chase shown on the headset-wearing colleague's monitor. */
export function drawRooftopFilm(ctx: CanvasRenderingContext2D, seconds: number) {
  const t = seconds % 6
  const ink = '#201b35'
  const fur = '#ffe9b8'
  const red = '#ec4946'
  const sky = ctx.createLinearGradient(0, 0, 0, 180)
  sky.addColorStop(0, '#674278')
  sky.addColorStop(.8, '#ff9660')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 320, 180)

  function shape(color: string, ...points: [number, number][]) {
    ctx.fillStyle = color
    ctx.beginPath()
    points.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y))
    ctx.closePath()
    ctx.fill()
  }
  function head() {
    shape(ink, [-23,0],[-27,-35],[-9,-24],[4,-25],[18,-40],[21,-13],[31,-5],[24,9],[5,21],[-15,13])
    shape(fur, [-20,-1],[-23,-29],[-9,-20],[6,-21],[16,-32],[17,-11],[27,-4],[22,6],[4,17],[-13,10])
    shape('#d39378', [-21,-25],[-12,-18],[-18,-13])
    shape(ink, [1,-9],[21,-13],[13,-4],[4,-3])
    shape('#fff', [7,-8],[16,-10],[11,-6])
    shape(ink, [22,0],[29,-3],[27,2])
  }

  ctx.fillStyle = '#ffd789'
  ctx.beginPath(); ctx.arc(242,66,36,0,2*Math.PI); ctx.fill()
  for (let i=0;i<13;i++) {
    const x=i*34-(t*32)%34
    const h=24+((i*29)%44)
    ctx.fillStyle='#6b526e'; ctx.fillRect(x,156-h,29,h)
  }
  ctx.save()
  if (t < 1.4) {
    // Tight close-up before the cut to the wide shot.
    ctx.translate(171+t*9,105); ctx.scale(3.1+t*.12,3.1+t*.12)
    shape(ink, [-52,40],[-26,14],[-11,10],[11,16],[21,34])
    shape(red, [-75,8],[-41,14],[-19,8],[10,16],[-1,23],[-41,19])
    head()
  } else {
    const jump=Math.min(1,Math.max(0,(t-2.25)/2))
    const lift=Math.sin(Math.PI*jump)
    const stride=Math.sin(t*15)*(1-lift)
    const scroll=(t-1.4)*83
    ctx.fillStyle=ink
    // The gap passes beneath the runner at the apex of the jump.
    const edge=225-scroll
    ctx.fillRect(edge-640,145,640,35); ctx.fillRect(edge+75,145,600,35)
    ctx.fillStyle='#da7464'
    ctx.fillRect(edge-640,145,640,4); ctx.fillRect(edge+75,145,600,4)
    ctx.translate(105+jump*85,112-lift*58-Math.abs(stride)*3)
    ctx.rotate(-.08*lift)
    shape('#2a2540', [-9,7],[4,9],[-8+stride*16,24],[-17+stride*21,33],[-26+stride*21,32],[-15+stride*13,19])
    shape('#49405c', [2,7],[13,8],[20-stride*13,21],[12-stride*20,33],[2-stride*20,33],[11-stride*12,21])
    shape(ink, [-15,12],[-13,-10],[0,-20],[15,-11],[16,12])
    shape('#edf0de', [-11,6],[-10,-9],[0,-16],[10,-10],[11,6])
    shape(ink, [6,-11],[12,-13],[23,-4],[33,-12],[36,-7],[24,2],[19,2])
    const wave=Math.sin(t*10)*5
    shape(red, [-51,-17+wave],[-33,-22-wave],[-15,-15],[4,-19],[10,-12],[-16,-9],[-34,-17-wave])
    ctx.translate(3,-22); ctx.scale(.58,.58); head()
  }
  ctx.restore()
  ctx.fillStyle=ink
  ctx.fillRect(0,0,320,8); ctx.fillRect(0,166,320,14)
  ctx.fillStyle='#70687b'; ctx.fillRect(11,172,298,2)
  ctx.fillStyle='#ff826a'; ctx.fillRect(11,172,298*t/6,2)
}
