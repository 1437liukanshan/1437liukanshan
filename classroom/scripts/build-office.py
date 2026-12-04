"""Convert the Connected Glasses FBX from a Meshy ZIP to the office preview GLB."""
import runpy
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

project = Path(__file__).resolve().parent.parent
reader = """
import fs from 'node:fs'
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js'
globalThis.window={URL}
globalThis.document={createElementNS:()=>({addEventListener(){},removeEventListener(){}})}
const dir=process.argv[1],bytes=fs.readFileSync(dir+'/model.fbx')
const scene=new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
const meshes=[]
scene.updateMatrixWorld(true)
scene.traverse(o=>{if(o.isMesh)meshes.push(o)})
if(meshes.length!==1||scene.animations.length)throw Error('Expected one static Meshy figure')
const mesh=meshes[0],base=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
const geom=base.index?base.toNonIndexed():base
for(const key of ['position','normal','uv'])fs.writeFileSync(dir+'/'+key+'.bin',Buffer.from(geom.attributes[key].array.buffer))
"""
with tempfile.TemporaryDirectory(dir=project/'test-results') as tmp, zipfile.ZipFile(sys.argv[1]) as archive:
    folder = Path(tmp)
    names = [n for n in archive.namelist() if 'Connected_Glasses_Fixed' in n]
    for suffix, local in [('.fbx','model.fbx'),('texture.png','color.png')]:
        (folder/local).write_bytes(archive.read(next(n for n in names if n.endswith(suffix))))
    subprocess.run(['node','--input-type=module','-e',reader,tmp], cwd=project,check=True)
    def load(name,channels):
        return np.fromfile(folder/(name+'.bin'),'<f4').reshape(-1,channels)
    pos,norm,uv=load('position',3),load('normal',3),load('uv',2)
    uv[:,1]=1-uv[:,1]
    pos[:,1]-=pos[:,1].min()
    pos*=1.12/pos[:,1].max()
    grid=np.rint((pos-pos.min(0))/.009).astype(np.int64)
    cell=(grid[:,0]*256+grid[:,1])*256+grid[:,2]
    # All texture islands at a spatial cell share its geometric centre.
    _,spatial=np.unique(cell,return_inverse=True)
    counts=np.bincount(spatial)
    centres=np.stack([np.bincount(spatial,weights=v)/counts for v in pos.T],axis=1)
    key=cell
    for v in uv.T:
        key=key*64+np.clip((v*32).astype('i4'),0,63)
    _,representatives,corners=np.unique(key,return_index=True,return_inverse=True)
    faces=corners.reshape(-1,3)
    a,b,c=spatial.reshape(-1,3).T
    faces=faces[(a!=b)&(a!=c)&(b!=c)]
    points=centres[spatial[representatives]]
    picture=Image.open(folder/'color.png').convert('RGB')
    picture.thumbnail((2048,2048),Image.Resampling.LANCZOS)
    writer=runpy.run_path(str(project/'scripts/build-people.py'))['write_glb']
    writer('office-kanshan',points[faces].reshape(-1,3),norm[representatives][faces].reshape(-1,3),
           uv[representatives][faces].reshape(-1,2),picture)
