from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parents[1] / "outputs/classroom/src/assets/finishes"
w, h = 640, 448
atlas = Image.new("RGB", (2*w, 2*h))
satin = Image.new("L", atlas.size)
y, x = np.mgrid[:h, :w]
for k, base in enumerate([(165,121,78),(162,119,77),(173,132,87),(163,126,82)]):
    rng = np.random.default_rng(322+k)
    slow = np.interp(np.arange(h), np.arange(0,h+16,16), rng.normal(0,2.5,len(np.arange(0,h+16,16))))
    drift = 8*np.sin(x/173+k)+3.0*np.sin(x/87+y/79)
    ring = np.hypot((x-w*(0.20+0.18*k))*0.48,y+drift+37+9*k)/7.7
    ring += 0.24*np.sin(ring*0.85)+0.12*np.cos(ring*1.72)
    stripe = np.maximum(0,np.cos(ring*2*np.pi))**7
    pore = rng.normal(0,1.8,(h,w))
    fibres = np.sin((y+drift)*2.4)*np.cos(x/49+y/12)
    grain = 0.52*slow[:,None]+1.4*np.sin(ring*1.23)-6.7*stripe+1.8*fibres+pore
    edge = np.minimum.reduce([x,w-1-x,y,h-1-y])
    width = 5 + 3*np.sin(x/31+k) + 2*np.sin(y/19+k)
    wear = np.exp(-edge/width)*(0.60+0.40*np.sin(x/39+y/33+k)**2)
    # Two soft contact patches where forearms rest; vary them independently by seat.
    elbow = np.exp(-((x-w*(0.18+0.03*k))/87)**2-((y-h*0.91)/66)**2)
    elbow += 0.82*np.exp(-((x-w*(0.78-0.025*k))/76)**2-((y-h*0.87)/59)**2)
    mottling = 1.5*np.sin(x/71+np.sin(y/56))*np.cos(y/39+k)
    color = np.array(base) + (grain+mottling)[...,None] + wear[...,None]*[39,40,33] + elbow[...,None]*[12,14,11]
    image = Image.fromarray(np.uint8(np.clip(color,0,255)))
    gloss = np.uint8(np.clip(177+23*wear-49*elbow+pore,0,255))
    draw = ImageDraw.Draw(image, "RGBA")
    for _ in range(58):
        px,py=rng.uniform(0,w),rng.uniform(0,h)
        dx,dy = rng.uniform(5,40),rng.uniform(-11,11)
        tint = (103,76,53) if rng.random()<0.48 else (220,194,155)
        draw.line((px,py,px+dx,py+dy),fill=(*tint,int(rng.integers(54,112))),width=1)
    for _ in range(22):
        px=rng.integers(w)
        py=rng.choice([rng.uniform(1,4),h-rng.uniform(2,5)])
        length=rng.uniform(4,22)
        inward=1 if py<h/2 else -1
        draw.polygon([(px,py),(px+3,py+inward*rng.uniform(1,3)),(px+length,py),(px+length*0.6,py-inward)],fill=(206,174,131,170))
    spot = (k%2*w,k//2*h)
    atlas.paste(image, spot)
    satin.paste(Image.fromarray(gloss),spot)
atlas.save(out/'classroom-veneer.jpg',quality=94,subsampling=0,optimize=True)
satin.save(out/'classroom-varnish.jpg',quality=87,optimize=True)
