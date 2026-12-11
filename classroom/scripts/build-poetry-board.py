"""Generate the transparent chalk layer for Liu Guo's Tang Duo Ling."""
from pathlib import Path
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parents[1] / 'src/assets/study/poetry-board.png'
sheet = Image.new('RGBA', (2560, 548))
draw = ImageDraw.Draw(sheet)
rng = random.Random(72)
font = Path(os.environ['WINDIR']) / 'Fonts/simkai.ttf'
white = (227, 227, 205)
buff = (231, 212, 148)
blue = (168, 205, 198)

def chalk(x, y, words, size, color=white):
    face = ImageFont.truetype(str(font), size)
    for i, char in enumerate(words):
        tile = Image.new('RGBA', (size*2, size*2))
        ImageDraw.Draw(tile).text((size//3, size//4), char, font=face,
            fill=(*color, rng.randint(190, 237)), anchor='lt')
        tile = tile.rotate(rng.uniform(-4, 4), Image.Resampling.BICUBIC)
        sheet.alpha_composite(tile, (int(x-size//3), int(y-size//4+2*math.sin(i*.51)+rng.uniform(-1.6,1.6))))
        x += size*rng.uniform(.95, 1.03)

def stroke(x, y, width, color):
    pts = [(x+i,y+1.7*math.sin(i/72)+rng.uniform(-.8,.8)) for i in range(0,width,5)]
    draw.line(pts, fill=(*color,188), width=3)

chalk(65,30,'唐多令',86,buff)
chalk(368,64,'南宋 · 刘过',46)
chalk(68,155,'芦叶满汀洲，寒沙带浅流。',49)
chalk(68,239,'二十年、重过南楼。',55)
chalk(68,335,'柳下系舟犹未稳，',49)
chalk(108,418,'能几日、又中秋。',49)
chalk(804,155,'黄鹤断矶头，故人今在否？',49)
chalk(804,239,'旧江山、浑是新愁。',55)
chalk(804,335,'欲买桂花同载酒，',52)
chalk(840,416,'终不似、少年游。',65,buff)
stroke(844,490,440,buff)
draw.arc((824,402,1047,494), 3, 355, fill=(*buff,174), width=3)
chalk(1635,64,'重过南楼',63,blue)
stroke(1630,140,550,blue)
chalk(1640,189,'二十年  →  又中秋',53)
chalk(1640,293,'江山依旧，故人何在？',50)
chalk(1675,395,'“欲买”与“终不似”',49,buff)
# The slate shows through the broken strokes and pressure varies across each line.
pixels = np.array(sheet)
noise = np.random.default_rng(48)
grain = noise.uniform(.42, 1.04, pixels.shape[:2])
grain[noise.random(grain.shape)<.14] *= .18
pixels[:,:,3] = np.clip(pixels[:,:,3]*grain,0,255).astype('uint8')
Image.fromarray(pixels).save(out, optimize=True)
