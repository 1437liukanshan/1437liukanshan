"""Build textured, metre-scale GLB background figures from aligned orthographic views."""
from pathlib import Path
import io
import json
import struct
import subprocess

import numpy as np
from PIL import Image, ImageFilter

work = Path(__file__).resolve().parent
out = work.parent / 'src/assets/people'
out.mkdir(exist_ok=True)
source = work.parent / 'art-source/people'
table = np.array(json.loads(subprocess.check_output(["node","--input-type=module","-e","import {triTable} from 'three/examples/jsm/objects/MarchingCubes.js'; console.log(JSON.stringify(Array.from(triTable)))"],cwd=work.parent))).reshape(256,16)
corners = np.array([[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]])
edges = np.array([[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]])


def views(path):
    image = Image.open(path).convert('RGBA')
    result = []
    for part in range(3):
        a = np.array(image.crop((part*image.width//3,0,(part+1)*image.width//3,image.height)))
        yy,xx = np.where(a[:,:,3]>175)
        patch = a[yy.min():yy.max()+1,xx.min():xx.max()+1].copy()
        # Bleed RGB across the silhouette for clean mip levels and small pose discrepancies.
        for row in patch:
            solid = np.flatnonzero(row[:,3]>100)
            if len(solid):
                ids = np.arange(len(row))
                j = np.searchsorted(solid,ids)
                l,r = solid[np.maximum(j-1,0)],solid[np.minimum(j,len(solid)-1)]
                row[:,:3] = row[np.where(ids-l<r-ids,l,r),:3]
        result.append(patch)
    return result


def spans(row):
    mask=np.asarray(row)>120
    changes=np.flatnonzero(np.diff(np.pad(mask.astype('int8'),1)))
    return [(a/len(row),b/len(row)) for a,b in changes.reshape(-1,2) if b-a>3]


def surface(field, step, origin):
    dims=np.array(field.shape)-1
    code=np.zeros(dims,'uint8')
    for b,c in enumerate(corners):
        block=field[tuple(slice(a,a+n) for a,n in zip(c,dims))]
        code|=(block>0).astype('uint8')<<b
    pos=np.argwhere((code>0)&(code<255))
    cases=table[code[tuple(pos.T)]]
    cell,slot=np.nonzero(cases>=0)
    end=edges[cases[cell,slot]]
    lo=pos[cell]+corners[end[:,0]]
    hi=pos[cell]+corners[end[:,1]]
    a,b=field[tuple(lo.T)],field[tuple(hi.T)]
    t=(a/(a-b))[:,None]
    points=lo+(hi-lo)*t
    gradients=np.stack(np.gradient(-field),axis=-1)
    normal=gradients[tuple(lo.T)]*(1-t)+gradients[tuple(hi.T)]*t
    normal/=np.maximum(1e-8,np.linalg.norm(normal,axis=1,keepdims=True))
    triangles=(origin+points*step).reshape(-1,3,3)
    normal=normal.reshape(-1,3,3)
    face=np.cross(triangles[:,1]-triangles[:,0],triangles[:,2]-triangles[:,0])
    flip=np.sum(face*normal.mean(axis=1),axis=1)<0
    triangles[flip]=triangles[flip][:,[0,2,1]]
    normal[flip]=normal[flip][:,[0,2,1]]
    return triangles,normal


def write_glb(name, position, normal, uv, tex):
    blob=bytearray()
    data={'asset':{'version':'2.0','generator':'classroom orthographic reconstruction'},
          'bufferViews':[],'accessors':[]}
    def chunk(raw):
        blob.extend(b'\0'*(-len(blob)%4))
        data['bufferViews'].append({'buffer':0,'byteOffset':len(blob),'byteLength':len(raw)})
        blob.extend(raw)
        return len(data['bufferViews'])-1
    def attribute(a,dtype,kind,component):
        entry={'bufferView':chunk(a.astype(dtype).tobytes()),'componentType':component,
               'count':len(a),'type':kind}
        if kind=='VEC3':
            entry.update(min=a.min(axis=0).tolist(),max=a.max(axis=0).tolist())
        data['accessors'].append(entry)
        return len(data['accessors'])-1
    vertices,indices=np.unique(np.round(np.column_stack([position,normal,uv]),6),axis=0,return_inverse=True)
    pos=attribute(vertices[:,:3],'<f4','VEC3',5126)
    norm=attribute(vertices[:,3:6],'<f4','VEC3',5126)
    texcoord=attribute(vertices[:,6:],'<f4','VEC2',5126)
    idx=attribute(indices,'<u4','SCALAR',5125)
    jpg=io.BytesIO()
    tex.save(jpg,format='JPEG',quality=91,subsampling=0,optimize=True)
    data.update(images=[{'bufferView':chunk(jpg.getvalue()),'mimeType':'image/jpeg'}],textures=[{'source':0}],
                materials=[{'pbrMetallicRoughness':{'baseColorTexture':{'index':0},'metallicFactor':0,'roughnessFactor':.94}}],
                meshes=[{'primitives':[{'attributes':{'POSITION':pos,'NORMAL':norm,'TEXCOORD_0':texcoord},'indices':idx,'material':0}]}],
                nodes=[{'name':name,'mesh':0}],scenes=[{'nodes':[0]}],scene=0)
    blob.extend(b'\0'*(-len(blob)%4))
    data['buffers']=[{'byteLength':len(blob)}]
    raw=json.dumps(data,separators=(',',':')).encode()
    raw+=b' '*(-len(raw)%4)
    (out/(name+'.glb')).write_bytes(struct.pack('<4sII',b'glTF',2,28+len(raw)+len(blob))+
        struct.pack('<I4s',len(raw),b'JSON')+raw+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
    print(name,len(vertices),'vertices',len(indices)//3,'triangles')


def build(name,filename,height,width,depth,rear,knots):
    images=views(source/filename)
    teacher=name.endswith('teacher')
    step=.010 if teacher else .016
    origin=np.array([-width/2-.055,-.035,rear-depth-.045])
    x,y,z=[np.arange(a,b,step) for a,b in zip(origin,[width/2+.06,height+.048,rear+.052])]
    field=np.full((len(x),len(y),len(z)),-.06)
    px,pz=np.meshgrid(x,z,indexing='ij')
    image_y=lambda world:np.interp(world,*np.array(knots).T)
    for j,h in enumerate(y):
        if h<0 or h>height: continue
        v=1-image_y(h)
        back,side=[spans(a[round(v*(len(a)-1)),:,3]) for a in images[:2]]
        for i,(left,right) in enumerate(back):
            for k,(front,far) in enumerate(side):
                # Above the raised elbow, pair the hand with the forward silhouette.
                if teacher and h>height*.70 and len(back)==len(side)==2 and i==k: continue
                # When both trouser legs separate in both views, give each leg
                # its own planted foot rather than duplicating both in depth.
                if teacher and h<height*.46 and len(back)==len(side)==2 and i!=k: continue
                cx=((left+right)/2-.5)*width
                cz=rear-depth+(front+far)*depth/2
                rx=max(.003,(right-left)*width/2)
                rz=max(.003,(far-front)*depth/2)
                distance=(1-np.sqrt(((px-cx)/rx)**2+((pz-cz)/rz)**2))*min(rx,rz)
                field[:,j,:]=np.maximum(field[:,j,:],distance)
    for axis in [0,1,2]:
        field=.20*np.roll(field,1,axis)+.60*field+.20*np.roll(field,-1,axis)
    tris,norm=surface(field,step,origin)
    # Choose the best measured projection per face. Back faces have priority
    # because the class is primarily observed from behind.
    n=norm.mean(axis=1)
    view=np.where(abs(n[:,0])>.89*abs(n[:,2]),1,np.where(n[:,2]>=0,0,2))
    u=np.where(view[:,None]==1,(tris[:,:,2]-rear+depth)/depth,
               .5+np.where(view[:,None]==0,1,-1)*tris[:,:,0]/width)
    v=1-image_y(tris[:,:,1])
    # Tile the three projection images with a gutter to protect atlas mipmaps.
    tw,th,pad=(512,1024,6) if teacher else (384,768,4)
    atlas=Image.new('RGB',((tw+2*pad)*3,th+2*pad))
    for i,a in enumerate(images):
        rgb=np.array(Image.fromarray(a[:,:,:3]).resize((tw,th),Image.Resampling.LANCZOS))
        atlas.paste(Image.fromarray(np.pad(rgb,((pad,pad),(pad,pad),(0,0)),mode='edge')),(i*(tw+2*pad),0))
    uv=np.stack([(view[:,None]*(tw+2*pad)+pad+u.clip(0,1)*tw)/atlas.width,
                 (pad+v.clip(0,1)*th)/atlas.height],axis=-1)
    write_glb(name,tris.reshape(-1,3),norm.reshape(-1,3),uv.reshape(-1,2),atlas)


if __name__=='__main__' and '--teacher' in __import__('sys').argv:
    build('literature-teacher','math-teacher.png',1.72,.64,.54,.13,[(0,0),(1.72,1)])
    raise SystemExit

if __name__=='__main__':
    build('student-writing','student-writing.png',1.24,.52,.72,.14,
      [(0,0),(.45,.315),(.77,.539),(1.24,1)])
    build('student-reading','student-reading.png',1.19,.48,.71,.14,
      [(0,0),(.45,.31),(.78,.54),(1.19,1)])
    build('math-teacher','math-teacher.png',1.72,.64,.54,.13,[(0,0),(1.72,1)])
