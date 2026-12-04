// CSS matrix3d that maps a rectangle of size w×h onto a projected quad (TL,TR,BR,BL).
export function quadMatrix(w:number,h:number,quad:number[]):string{
  const [x0,y0,x1,y1,x2,y2,x3,y3]=quad
  const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3
  const dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3
  let a:number,b:number,c:number,d:number,e:number,f:number,g:number,hh:number
  if(Math.abs(dx3)<1e-7&&Math.abs(dy3)<1e-7){
    a=x1-x0;b=x2-x1;c=x0;d=y1-y0;e=y2-y1;f=y0;g=0;hh=0
  }else{
    const den=dx1*dy2-dx2*dy1||1e-9
    g=(dx3*dy2-dx2*dy3)/den
    hh=(dx1*dy3-dx3*dy1)/den
    a=x1-x0+g*x1;b=x3-x0+hh*x3;c=x0
    d=y1-y0+g*y1;e=y3-y0+hh*y3;f=y0
  }
  const m11=a/w,m12=d/w,m14=g/w
  const m21=b/h,m22=e/h,m24=hh/h
  return `matrix3d(${m11},${m12},0,${m14},${m21},${m22},0,${m24},0,0,1,0,${c},${f},0,1)`
}
