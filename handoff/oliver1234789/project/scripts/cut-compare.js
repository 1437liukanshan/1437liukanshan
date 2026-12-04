/* cut-compare —— 切点对位 / 跳跃幅度的可视化证据
 *
 * 把「3D 落地压扁帧」和「2D 落地半蹲首帧」50/50 叠在一起：
 *   - 对位正确 → 只看到一张轮廓清晰的图（重影只出现在画风差异的细边上）
 *   - 有横移/上下跳 → 整条身体会拖出一侧的重影
 * 同时输出差异图（红 = 两帧差异大的像素），对位正确时红色只会是轮廓细线。
 *
 * 跳跃则是「下蹲帧 vs 空中转到一半那一帧」叠图，用来看 360° 转身幅度与有没有横移。
 *
 * 用法：electron scripts/cut-compare.js --dir=docs/acceptance/action2d
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, nativeImage } = require('electron');

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const DIR = path.resolve(arg('dir', path.join(__dirname, '..', 'docs', 'acceptance', 'action2d')));

const ACTION_PAIRS = ['greeting', 'sleepy', 'wander'];
// 去程「下蹲蓄力」vs「空中转到一半」：看 360° 转身幅度与有没有横移
const JUMP_PAIR = ['stage-01-3d-crouch.png', 'stage-03-3d-spin360.png'];
// 回程「下蹲底部切 3D」vs「3D 起跳转 360°」：证明回程不是纯跳、也在转圈
const RETURN_PAIR = ['stage-07-cut-3d.png', 'stage-08-return-spin360.png'];

function decode(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  return { size: img.getSize(), data: img.toBitmap() };
}

function write(file, buf, size) {
  fs.writeFileSync(file, nativeImage.createFromBitmap(buf, size).toPNG());
}

/** 两帧叠加 + 差异图，返回差异像素数与范围 */
function compare(fileA, fileB, outOverlay, outDiff) {
  const a = decode(path.join(DIR, fileA));
  const b = decode(path.join(DIR, fileB));
  if (!a || !b) return null;
  const w = Math.min(a.size.width, b.size.width);
  const h = Math.min(a.size.height, b.size.height);
  const overlay = Buffer.alloc(w * h * 4);
  const diff = Buffer.alloc(w * h * 4);
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  let strong = 0;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * a.size.width + x) * 4;
      const o = (y * w + x) * 4;
      const b0 = a.data[i];
      const g0 = a.data[i + 1];
      const r0 = a.data[i + 2];
      const b1 = b.data[i];
      const g1 = b.data[i + 1];
      const r1 = b.data[i + 2];

      overlay[o] = (b0 + b1) >> 1;
      overlay[o + 1] = (g0 + g1) >> 1;
      overlay[o + 2] = (r0 + r1) >> 1;
      overlay[o + 3] = 255;

      const d = Math.max(Math.abs(r0 - r1), Math.abs(g0 - g1), Math.abs(b0 - b1));
      if (d > 40) {
        strong += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        diff[o] = 0;
        diff[o + 1] = 0;
        diff[o + 2] = 255;
      } else {
        const v = 255 - Math.min(90, d * 2);
        diff[o] = v;
        diff[o + 1] = v;
        diff[o + 2] = v;
      }
      diff[o + 3] = 255;
    }
  }

  write(path.join(DIR, outOverlay), overlay, { width: w, height: h });
  write(path.join(DIR, outDiff), diff, { width: w, height: h });
  return { w, h, strong, box: [minX, minY, maxX, maxY] };
}

app.whenReady().then(() => {
  let ok = 0;
  for (const name of ACTION_PAIRS) {
    const r = compare(
      name + '-cut-3d.png',
      name + '-cut-2d.png',
      'cut-overlay-' + name + '.png',
      'cut-diff-' + name + '.png',
    );
    if (!r) {
      console.log('[cmp] ' + name + '：缺帧，跳过');
      continue;
    }
    ok += 1;
    console.log(
      '[cmp] ' + name + ' 叠图 ' + r.w + 'x' + r.h +
        ' 差异 ' + r.strong + 'px 范围 x' + r.box[0] + '..' + r.box[2] +
        ' y' + r.box[1] + '..' + r.box[3],
    );
  }
  const sv = compare(JUMP_PAIR[0], JUMP_PAIR[1], 'jump-overlay.png', 'jump-diff.png');
  if (sv) {
    ok += 1;
    console.log('[cmp] jump 叠图 差异 ' + sv.strong + 'px 范围 y' + sv.box[1] + '..' + sv.box[3]);
  }
  const rv = compare(RETURN_PAIR[0], RETURN_PAIR[1], 'return-overlay.png', 'return-diff.png');
  if (rv) {
    ok += 1;
    console.log('[cmp] return 叠图 差异 ' + rv.strong + 'px 范围 y' + rv.box[1] + '..' + rv.box[3]);
  }
  console.log('[cmp] 生成 ' + ok + ' 组叠图 → ' + DIR);
  app.quit();
});
