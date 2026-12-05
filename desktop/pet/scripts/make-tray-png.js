/* 生成托盘图标 resources/tray.png（纯 Node，无第三方依赖）
 * 用法：node scripts/make-tray-png.js
 * 4x 超采样抗锯齿，32×32 RGBA。
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 32;
const SS = 4; // 超采样倍数

/* ---------------- 形状 ---------------- */

const ellipse = (x, y, cx, cy, rx, ry) => {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
};

const triangle = (x, y, ax, ay, bx, by, cx, cy) => {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
};

// 身体（头身一坨）+ 两只耳朵 + 脚 + 手
function inBody(x, y) {
  return (
    ellipse(x, y, 16, 20.5, 9.6, 10.2) ||
    triangle(x, y, 7.2, 15, 10, 3.2, 14.2, 15) ||
    triangle(x, y, 17.8, 15, 22, 3.2, 24.8, 15)
  );
}

function inFoot(x, y) {
  return ellipse(x, y, 13.2, 29.4, 2.3, 1.7) || ellipse(x, y, 18.8, 29.4, 2.3, 1.7);
}

function inHand(x, y) {
  return ellipse(x, y, 6.4, 22, 1.5, 2.4) || ellipse(x, y, 25.6, 22, 1.5, 2.4);
}

function inNose(x, y) {
  return ellipse(x, y, 16, 21, 3.3, 2.7);
}

const FILL = [250, 251, 253];
const STROKE = [52, 58, 71];
const DARK = [26, 28, 34];

/* ---------------- 绘制（超采样） ---------------- */

function sample(x, y) {
  if (inNose(x, y) || inFoot(x, y) || inHand(x, y)) return DARK;
  if (!inBody(x, y)) return null;

  // 边缘检测：往四周探一点，碰到形状外就当作描边
  const e = 0.9;
  const edge =
    !inBody(x + e, y) || !inBody(x - e, y) || !inBody(x, y + e) || !inBody(x, y - e);
  return edge ? STROKE : FILL;
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);

for (let py = 0; py < SIZE; py += 1) {
  for (let px = 0; px < SIZE; px += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    let hits = 0;

    for (let sy = 0; sy < SS; sy += 1) {
      for (let sx = 0; sx < SS; sx += 1) {
        const x = px + (sx + 0.5) / SS;
        const y = py + (sy + 0.5) / SS;
        const color = sample(x, y);
        if (color) {
          r += color[0];
          g += color[1];
          b += color[2];
          hits += 1;
        }
      }
    }

    const index = (py * SIZE + px) * 4;
    if (hits === 0) {
      rgba[index] = 0;
      rgba[index + 1] = 0;
      rgba[index + 2] = 0;
      rgba[index + 3] = 0;
      continue;
    }

    rgba[index] = Math.round(r / hits);
    rgba[index + 1] = Math.round(g / hits);
    rgba[index + 2] = Math.round(b / hits);
    rgba[index + 3] = Math.round((hits / (SS * SS)) * 255);
  }
}

/* ---------------- PNG 编码 ---------------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

function encodePng(width, height, pixels) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outputDir = path.join(__dirname, '..', 'resources');
fs.mkdirSync(outputDir, { recursive: true });

const file = path.join(outputDir, 'tray.png');
fs.writeFileSync(file, encodePng(SIZE, SIZE, rgba));
console.log('已生成 ' + file + '（' + SIZE + '×' + SIZE + '，' + fs.statSync(file).size + ' bytes）');
