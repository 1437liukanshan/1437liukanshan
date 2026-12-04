from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parents[1] / "outputs/classroom/src/assets/finishes"
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(208)


def noise(h, w, rows, cols):
    grid = rng.normal(size=(rows, cols))
    y, x = np.mgrid[:h, :w]
    x, y = x * cols / w, y * rows / h
    i, j = x.astype(int), y.astype(int)
    a, b = x - i, y - j
    a, b = a*a*(3-2*a), b*b*(3-2*b)
    top = grid[j, i]*(1-a) + grid[j, (i+1)%cols]*a
    bottom = grid[(j+1)%rows, i]*(1-a) + grid[(j+1)%rows, (i+1)%cols]*a
    return top*(1-b) + bottom*b


def painted(base, variation):
    return Image.fromarray(np.uint8(np.clip(np.array(base) + variation[..., None], 0, 255)))


def save(image, name):
    image.save(out / (name + ".jpg"), quality=92, subsampling=0, optimize=True)


h = w = 768
y, x = np.mgrid[:h,:w]
roller = 2.9*noise(h,w,7,6) + 1.6*noise(h,w,35,31) + rng.normal(0,2.4,(h,w))
save(painted([216,216,210], roller*0.70), "limewash")
wall = np.zeros((h,w,3)) + [221,219,211]
edge = int(h*(1-0.91/3.55))
wall[edge:] = [161,172,158]
wall[edge:edge+2] = [146,156,144]
wall += roller[...,None]
save(Image.fromarray(np.uint8(np.clip(wall,0,255))), "painted-wall")

h = w = 512
stone = painted([163,164,156], 3.8*noise(h,w,13,13)+rng.normal(0,4,(h,w)))
draw = ImageDraw.Draw(stone)
palette = [(201,199,185),(216,214,202),(133,136,131),(111,111,105),(184,178,159)]
for _ in range(4600):
    cx, cy = rng.uniform(0,w), rng.uniform(0,h)
    radius = rng.uniform(0.9,3.5)
    angles = np.sort(rng.uniform(0,2*np.pi,5))
    points = [(cx+np.cos(a)*radius,cy+np.sin(a)*radius*0.7) for a in angles]
    color = palette[rng.integers(len(palette))]
    for dx in ([0,-w] if cx>w-4 else [0,w] if cx<4 else [0]):
        for dy in ([0,-h] if cy>h-4 else [0,h] if cy<4 else [0]):
            draw.polygon([(u+dx,v+dy) for u,v in points],fill=color)
save(stone,"terrazzo")

h,w = 384,1024
y,x = np.mgrid[:h,:w]
warp = 5*np.sin(2*np.pi*x/w) + 2*noise(h,w,5,3)
grain = 3.6*np.cos(2*np.pi*(y+warp)/16)+1.8*np.cos(2*np.pi*(y+warp)/6)
grain += 5.0*noise(h,w,72,3) + rng.normal(0,1.6,(h,w))
save(painted([153,120,89],grain),"varnished-wood")

h,w = 384,1536
y,x=np.mgrid[:h,:w]
chalk = 1.6*noise(h,w,14,34) + 1.1*noise(h,w,31,74) + rng.normal(0,1.65,(h,w))
for _ in range(62):
    cx,cy=rng.uniform(0,w),rng.uniform(0,h)
    tilt=rng.uniform(-0.20,0.20)
    offset=y-cy-tilt*(x-cx)-7*np.sin((x-cx)/95)
    streak=np.exp(-((x-cx)/rng.uniform(68,176))**4-(offset/rng.uniform(8,22))**4)
    chalk+=rng.uniform(0.8,3.8)*streak*(0.82+0.18*np.cos(offset*0.8))
chalk+=4.5*np.exp(-(h-1-y)/15)
save(painted([64,82,76],chalk),"chalkboard")
