from pathlib import Path
from math import sin, hypot

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageChops


def draw_notes(destination):
    rng = np.random.default_rng(317)
    size = (1536, 352)
    white = Image.new('L', size)
    yellow = Image.new('L', size)

    def words(mask, x, y, content, height, pressure):
        for i, ch in enumerate(content):
            if ch == ' ':
                x += height * .28
                continue
            han = ord(ch) > 0x2fff
            fontname = 'STXINGKA.TTF' if han else 'segoepr.ttf'
            font = ImageFont.truetype('C:/Windows/Fonts/' + fontname,
                                      round(height * rng.uniform(.92, 1.07)))
            glyph = Image.new('L', (height * 3, height * 3))
            ImageDraw.Draw(glyph).text((height, height), ch, anchor='ls', font=font,
                                       fill=round(pressure * rng.uniform(.77, 1)))
            glyph = glyph.rotate(rng.uniform(-6, 5), Image.Resampling.BICUBIC,
                                 center=(height, height * .64))
            baseline = y + 2.8 * sin(i * .8) + rng.uniform(-2, 2)
            layer = Image.new('L', size)
            layer.paste(glyph, (round(x-height), round(baseline-height)))
            mask.paste(ImageChops.lighter(mask, layer))
            x += font.getlength(ch) * rng.uniform(.86, 1.03)
        return x

    def stroke(mask, path, thickness, pressure):
        pen = ImageDraw.Draw(mask)
        phase = rng.uniform(0, 6.28)
        travel = 0
        for a, b in zip(path, path[1:]):
            length = hypot(b[0]-a[0], b[1]-a[1])
            for t in np.linspace(0, 1, max(2, round(length * 1.6))):
                distance = travel + t * length
                x = a[0] + t * (b[0]-a[0]) + .48 * sin(distance / 14 + phase)
                y = a[1] + t * (b[1]-a[1]) + .64 * sin(distance / 19 + phase)
                r = thickness * (.47 + .10 * sin(distance / 12))
                pen.ellipse((x-r, y-r, x+r, y+r),
                            fill=round(pressure * (.82 + .15 * sin(distance / 24 + phase))))
            travel += length

    words(white, 50, 63, '2.1   二次函数的图象', 48, 235)
    stroke(yellow, [(184, 76), (268, 74), (361, 76), (412, 72)], 3.0, 185)
    words(white, 76, 145, 'f(x) = x² − 2x + 1', 42, 232)
    words(white, 156, 208, '= (x − 1)²', 43, 216)
    words(white, 51, 287, '顶点 (1, 0)   对称轴 x = 1', 34, 203)

    stroke(white, [(585, 251), (667, 248), (776, 250), (903, 245)], 3.1, 194)
    stroke(white, [(893, 240), (903, 245), (891, 251)], 2.8, 187)
    stroke(white, [(672, 289), (670, 225), (672, 141), (668, 48)], 3.2, 202)
    stroke(white, [(662, 60), (668, 48), (675, 61)], 2.8, 193)
    curve = [(x, 248 - .0104 * (x-742)**2 + 1.25 * sin(x / 17)) for x in range(610, 878, 4)]
    stroke(yellow, curve, 4.3, 233)
    words(white, 902, 266, 'x', 23, 189)
    words(white, 646, 53, 'y', 24, 186)
    words(white, 739, 280, '1', 23, 184)

    words(white, 981, 81, '课堂练习', 49, 224)
    words(white, 1004, 158, '1) 求 f(3) 的值', 38, 216)
    words(white, 986, 238, '2) 写出单调递增区间', 38, 207)

    # Fine pinholes share the same grain field across both chalk colours.
    def grain(grid):
        tile = Image.fromarray(rng.integers(0, 256, grid, dtype=np.uint8))
        return np.asarray(tile.resize(size, Image.Resampling.BICUBIC)) / 255

    tooth = .62 + .38 * grain((82, 340))
    tooth *= np.where(rng.random(size[::-1]) < .115, .13, 1)
    pressure = .72 + .28 * grain((11, 38))
    w, y = np.asarray(white), np.asarray(yellow)
    rgb = np.where((y > w)[:, :, None], [220, 200, 144], [222, 222, 208])
    alpha = np.maximum(w, y) * tooth * pressure
    Image.fromarray(np.dstack((rgb, alpha)).astype('uint8')).save(destination, optimize=True)


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    draw_notes(root / 'outputs/classroom/src/assets/study/board-notes.png')
