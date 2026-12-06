/* Windows: electron --force-device-scale-factor=1.25 scripts/drag-size-e2e.js
 * 运行真实桌宠，只用合成光标轨迹代替移动用户的系统鼠标。 */
'use strict';

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');

process.env.LKS_E2E = '1';
process.env.LKS_E2E_DISABLE_IDLE = '1';
process.env.LKS_TEST_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lks-drag-size-'));
process.env.LKS_CONFIG_FILE = path.join(process.env.LKS_TEST_USER_DATA, 'chat.env');
// 桌宠的入场走位也会移动窗口。等主进程完成交棒后才开始测手动拖动。
const arrived = new Promise(resolve => {
  const log = console.log;
  console.log = (...args) => {
    log(...args);
    if (args[0] === '[3d] 入场完成，右下角为 3D Idle') {
      console.log = log;
      resolve();
    }
  };
});
require('../main');

async function run() {
  await arrived;
  const pet = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('pet3d.html'));
  assert.ok(pet?.isVisible(), '3D 桌宠未出现');
  await sleep(900); // 等入场原地转身完成
  const evaluate = code => pet.webContents.executeJavaScript(code);
  const measure = () => evaluate('window.__pet3d.ready.then(api => api.measureBody())');
  const before = await measure();
  assert.ok(before.ok);
  const origin = pet.getBounds();
  const x = Math.round(before.centerX);
  const y = Math.round(before.centerY);
  const cursor = { x: origin.x + x, y: origin.y + y };
  screen.getCursorScreenPoint = () => ({ ...cursor });

  const input = pet.webContents.debugger;
  input.attach();
  const mouse = (type, clientX, buttons) => input.sendCommand('Input.dispatchMouseEvent', {
    type, x: clientX, y, button: 'left', buttons, clickCount: 1,
  });
  const began = once(ipcMain, 'pet3d:drag-begin');
  await mouse('mousePressed', x, 1);
  await mouse('mouseMoved', x - 10, 1);
  await began;
  const samples = [];
  for (let i = 0; i < 80; i++) {
    cursor.x -= 1;
    cursor.y -= 1;
    await sleep(24);
    if (i % 10 === 9) samples.push({ bounds: pet.getBounds(), body: await measure() });
  }
  const ended = once(ipcMain, 'pet3d:drag-end');
  await mouse('mouseReleased', x - 10, 0);
  await ended;
  await sleep(700); // 松手回弹完成后再量最终姿态
  samples.push({ bounds: pet.getBounds(), body: await measure() });
  assert.ok(Math.abs(pet.getBounds().x - origin.x) > 50, '拖动没有移动窗口');
  console.log('拖动前', origin.width, origin.height, before.width, before.height,
    '拖动后', samples.at(-1).bounds, samples.at(-1).body);
  for (const { bounds, body } of samples) {
    assert.ok(Math.abs(bounds.width - origin.width) <= 2 && Math.abs(bounds.height - origin.height) <= 2,
      '窗口在持续拖动中改变了尺寸');
    assert.ok(body.ok && Math.abs(body.width - before.width) <= 3 && Math.abs(body.height - before.height) <= 4,
      '拖动中可见模型的尺寸超出待机呼吸误差');
  }
}

const timeout = setTimeout(() => { console.error('拖动验收超时'); app.exit(1); }, 60000);
run().then(() => { clearTimeout(timeout); app.exit(0); })
  .catch(error => { console.error(error); app.exit(1); });
