from pathlib import Path
from PIL import Image, ImageOps
import numpy as np

source = Path.home() / '.codex/generated_images/01a20dfd-bf0f-7131-a161-cf053d145406'
assets = Path(__file__).resolve().parents[1] / 'outputs/classroom/src/assets'
out = assets / 'realism'
out.mkdir(exist_ok=True)
yard = Image.open(source/'exec-ba523c54-3078-4d18-82b0-382071b5cd06.png').convert('RGB')
yard.save(out/'campus-afternoon.jpg',quality=93,subsampling=0,optimize=True)
atlas = Image.open(source/'exec-0603b3df-06ce-45e7-bf5a-c33a3a1239b2.png').convert('RGB')
m = atlas.width//2
wood,plaster,cloth,fur = [atlas.crop((x+3,y+3,x+m-3,y+m-3)) for x,y in [(0,0),(m,0),(0,m),(m,m)]]

def export(arr,name):
    Image.fromarray(np.uint8(np.clip(arr,0,255))).save(out/(name+'.jpg'),quality=92,subsampling=0,optimize=True)

def calibrate(image,base,contrast):
    samples=np.asarray(image,dtype=float)
    return base + (samples-samples.mean(axis=(0,1))) * contrast

export(calibrate(fur,[235,233,228],1.2),'short-nap')
export(calibrate(cloth,[223,216,199],.79),'curtain-weave')
export(calibrate(plaster,[215,210,201],.93),'plaster')
wall=np.asarray(Image.open(assets/'finishes/painted-wall.jpg'),dtype=float)
grain=calibrate(plaster.resize((wall.shape[1],wall.shape[0])),[0,0,0],1.15)
rows=np.linspace(0,1,len(wall))[:,None,None]
wall=wall+grain-9*np.exp(-((rows-.99)/.06)**2)-6*np.exp(-(rows/.043)**2)
export(wall,'classroom-wall')

# Preserve the accepted four wear masks and their registration with the varnish map.
old=np.array(Image.open(assets/'finishes/classroom-veneer.jpg'),dtype=float)
h,w=old.shape[0]//2,old.shape[1]//2
for k in range(4):
    sample=wood.crop((k*18, (k%2)*77,wood.width-12*k,wood.height-(3-k)*15))
    if k%2: sample=ImageOps.mirror(sample)
    tile=old[k//2*h:(k//2+1)*h,k%2*w:(k%2+1)*w]
    tile[:]+=calibrate(sample.resize((w,h)),[0,0,0],.92)
export(old,'desk-veneer')
tree=Image.open(source/'exec-02d499e6-9560-4af0-b77c-8c5bc4381b92.png')
assert tree.mode=='RGBA' and tree.getchannel('A').getextrema()==(0,255)
tree.save(out/'plane-tree.webp',quality=92,method=6)
