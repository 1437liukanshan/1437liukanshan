/* 把 assets/pet/manifest.json 编译成 assets/pet/manifest.data.js
 * 为什么要这一步：
 *   file:// 页面里 fetch/XHR 读本地 JSON 会被 Chromium 的同源策略拦掉，
 *   而 <script src> 不受影响。所以用一个生成脚本把 JSON 包成 JS，
 *   manifest.json 仍然是唯一真源，业务代码里不出现任何素材路径。
 * 用法：node scripts/build-manifest-data.js（npm start 会自动跑）
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = path.join(root, 'assets', 'pet', 'manifest.json');
const target = path.join(root, 'assets', 'pet', 'manifest.data.js');

function main() {
  if (!fs.existsSync(source)) {
    console.error('[manifest] 找不到源文件：' + source);
    process.exitCode = 1;
    return;
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(source, 'utf8'));
  } catch (error) {
    console.error('[manifest] manifest.json 解析失败：' + error.message);
    process.exitCode = 1;
    return;
  }

  if (!raw || typeof raw.states !== 'object') {
    console.error('[manifest] manifest.json 缺少 states');
    process.exitCode = 1;
    return;
  }

  // 规范化：让每个 state 都有显式的 src / type / loop（首选素材），
  // candidates 保留完整降级链，fallback 是它的可读镜像
  const normalized = JSON.parse(JSON.stringify(raw));
  Object.keys(normalized.states).forEach((name) => {
    const def = normalized.states[name] || {};
    const chain = Array.isArray(def.candidates) ? def.candidates : [];
    const first = chain[0];

    if (first && first.src) {
      if (!def.src) def.src = first.src;
      if (!def.type) def.type = first.type || 'png';
      if (typeof def.loop !== 'boolean') def.loop = first.loop !== false;
    }

    def.fallback = chain.slice(1).map((item) => item && item.src).filter(Boolean);
  });

  const banner = [
    '/* 由 scripts/build-manifest-data.js 自动生成，请勿手改。',
    ' * 源文件：assets/pet/manifest.json',
    ' * 生成时间：' + new Date().toISOString(),
    ' */',
  ].join('\n');

  const body =
    banner +
    '\nwindow.__PET_MANIFEST__ = ' +
    JSON.stringify(normalized, null, 2) +
    ';\n';

  fs.writeFileSync(target, body, 'utf8');

  const stateCount = Object.keys(raw.states).length;
  console.log('[manifest] 已生成 manifest.data.js（' + stateCount + ' 个状态）');
}

main();
