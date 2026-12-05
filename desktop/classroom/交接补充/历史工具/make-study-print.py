from pathlib import Path
from math import cos, sin, pi
import re
from PIL import Image, ImageDraw, ImageFont
import numpy as np

out=Path(__file__).resolve().parents[1]/'outputs/classroom/src/assets/study'
out.mkdir(parents=True,exist_ok=True)
F=Path('C:/Windows/Fonts')
rng=np.random.default_rng(215)
def font(size,face='simsun.ttc'):
    return ImageFont.truetype(str(F/face),size)
def write(draw,xy,t,size,color,face='simsun.ttc',anchor=None):
    if anchor is None and ('²' in t or '−' in t):
        x,y=xy
        for run in re.findall(r'[A-Za-z0-9²−()=+ .]+|[^A-Za-z0-9²−()=+ .]+',t):
            family='georgia.ttf' if re.fullmatch(r'[A-Za-z0-9²−()=+ .]+',run) else face
            f=font(size,family)
            draw.text((x,y+size),run,font=f,fill=color,anchor='ls')
            x+=draw.textlength(run,font=f)
    else:
        draw.text(xy,t,font=font(size,face),fill=color,anchor=anchor)
def paper(im,name,grain=1.4):
    arr=np.array(im.convert('RGB')).astype(float)
    arr+=rng.normal(0,grain,(*arr.shape[:2],1))
    Image.fromarray(np.uint8(np.clip(arr,0,255))).save(out/(name+'.jpg'),quality=91,subsampling=0)

for i,(name,title,sub,color,ink) in enumerate([
    ('math','数学','函数与图象','#476964','#f1e6ce'),('workbook','习题精选','数学专题训练','#bc8356','#352d25'),
    ('chinese','语文','阅读与表达','#5b6676','#eee9d8'),('revision','复习笔记','知识梳理','#d5c8a8','#414e47')]):
    im=Image.new('RGB',(384,512),color); d=ImageDraw.Draw(im)
    d.rectangle((12,0,15,512),fill=ink)
    write(d,(39,36),'普通高中课程学习资料',15,ink)
    d.line((38,72,348,72),fill=ink,width=2)
    write(d,(35,92),title,63,ink,'msyhbd.ttc')
    write(d,(40,191),sub,24,ink)
    for n in range(14):
        a=0.24*n
        points=[(58+j*3,331+34*sin(j/21+a)+n*4+(i-1)*j*.09) for j in range(91)]
        d.line(points,fill=ink,width=1)
    write(d,(39,461),'高三  /  课堂用书',16,ink)
    paper(im,name)

im=Image.new('RGB',(480,640),'#eae5d8'); d=ImageDraw.Draw(im)
write(d,(240,37),'高三数学随堂练习',30,'#333833','msyhbd.ttc','mt')
write(d,(240,90),'函数的图象与性质',19,'#505750',anchor='mt')
d.line((28,131,452,131),fill='#84867a',width=2)
write(d,(28,145),'班级 __________    姓名 __________',17,'#4f524a')
for i,(question,body) in enumerate([('一、化简与求值','已知 f(x) = x² − 2x + 1，求 f(3)。'),('二、画出函数图象','标出函数的顶点、对称轴与零点。'),('三、讨论单调性','写出函数的单调递增区间。')]):
    y=208+i*119;write(d,(32,y),question,21,'#3e433c')
    write(d,(32,y+38),body,16,'#565a51')
    d.line((32,y+84,437,y+84),fill='#a6a79c')
paper(im,'exam')
im=Image.new('RGB',(384,480),'#e8dfc8');d=ImageDraw.Draw(im)
for i in range(36,480,23): d.line((18,i,367,i),fill='#c6c9b8')
for x,y,t in [(22,40,'草稿'),(38,94,'f(x) = (x − 1)²'),(53,139,'f(3) = 4'),(48,232,'x = 1')]:
    write(d,(x,y),t,20,'#656b67','simkai.ttf')
d.line((180,381,180,252),fill='#687174',width=2);d.line((140,366,329,366),fill='#687174',width=2)
d.line([(x,365-(x-229)**2*.012) for x in range(145,319)],fill='#687174',width=2)
paper(im,'scratch')

im=Image.new('RGB',(1800,180),'#a2312a');d=ImageDraw.Draw(im)
for i,ch in enumerate('勤学笃行求实进取'):
    write(d,(160+(i*184)+(56 if i>=4 else 0),90),ch,122,'#eedcbc','simhei.ttf','mm')
paper(im,'banner',2)
im=Image.new('RGB',(384,450),'#e4ddc9');d=ImageDraw.Draw(im)
d.rectangle((5,5,379,445),outline='#a44336',width=7);d.rectangle((7,7,376,115),fill='#ac3f33')
write(d,(192,62),'高考倒计时',49,'#f1e7d3','simhei.ttf','mm')
write(d,(182,247),'137',146,'#9d342a','msyhbd.ttc','mm')
write(d,(192,373),'天',43,'#5b4b3d','simhei.ttf','mm')
paper(im,'countdown')
im=Image.new('RGB',(384,384),'#e6dfce');d=ImageDraw.Draw(im); c=192
for m in range(60):
    a=m*pi/30-pi/2;r=168 if m%5==0 else 176
    d.line((c+r*cos(a),c+r*sin(a),c+181*cos(a),c+181*sin(a)),fill='#4d504a',width=4 if m%5==0 else 2)
for n in range(1,13):
    a=n*pi/6-pi/2;write(d,(c+145*cos(a),c+145*sin(a)),str(n),28,'#424740','msyh.ttc','mm')
for pos,r,width in [((4+35/60)/12,89,8),(35/60,128,5)]:
    a=pos*2*pi-pi/2;d.line((c,c,c+r*cos(a),c+r*sin(a)),fill='#313933',width=width)
d.ellipse((c-7,c-7,c+7,c+7),fill='#46423d');paper(im,'clock')

from chalkboard import draw_notes
draw_notes(out/'board-notes.png')
