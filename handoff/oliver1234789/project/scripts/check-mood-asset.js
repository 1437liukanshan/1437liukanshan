#!/usr/bin/env node
/**
 * 合体 3D 情绪资产校验（纯只读工具，不加载渲染、不改任何产品代码）。
 *
 * 验证单个 glb 是否满足「三个同骨架 body mesh」规格。
 * 真实资产结构（pet_mood.glb，Blender 导出）：
 *   - body 命名在 **node** 上（node.mesh 指向 mesh，node.skin 指向同一 skin）
 *     mesh 名是 Mesh_0 / Mesh_0.001 / char1，不带 body 前缀
 *   - 1 个 Armature(24 joint) + 1 个 skin + 1 个 walking 动画
 *   - 三个 body 顶点数不同（分别生成模型的已知代价，用户已接受，切换时可能有轻微变化）
 *   - 三个 body 共用同一套骨骼 / skin / Walk，运行时只切 visible，不重新绑骨
 *
 * 用法：
 *   node scripts/check-mood-asset.js <path-to.glb>   校验指定文件
 *   node scripts/check-mood-asset.js --self-test      用内置合规结构自检判据本身
 *   node scripts/check-mood-asset.js                 打印用法 + 默认目标路径状态
 *
 * 退出码：0 = 合格 / 自检通过，1 = 不合格，2 = 用法错误或文件不可读。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WANT = ['body_normal', 'body_happy', 'body_annoyed'];
const MIN_JOINTS = 20; // 项目 liukanshan_retry.glb 为 24 joint Armature
// 兼容项目无前缀命名（Head）与 mixamo 前缀命名（mixamorig:Head）
const REQUIRED_BONES = [
  /^(?:mixamorig:)?head$/i,
  /^(?:mixamorig:)?neck$/i,
  /^(?:mixamorig:)?leftarm$/i,
  /^(?:mixamorig:)?rightarm$/i,
  /^(?:mixamorig:)?leftforearm$/i,
  /^(?:mixamorig:)?rightforearm$/i,
];
const DEFAULT_TARGET = path.join(__dirname, '..', 'assets', 'pet', 'pet_mood.glb');

function parseGlb(file) {
  const b = fs.readFileSync(file);
  if (b.length < 20 || b.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error('不是有效 GLB（magic 应为 glTF）');
  }
  const jsonLen = b.readUInt32LE(12);
  return JSON.parse(b.slice(20, 20 + jsonLen).toString('utf8'));
}

/** 对解析后的 glTF JSON 执行全部判据，返回 [{name, ok, detail, info}] */
function checkGlbJson(g) {
  const checks = [];
  const add = (name, ok, detail, info) =>
    checks.push({ name, ok: Boolean(ok), detail: String(detail), info: Boolean(info) });

  const meshes = g.meshes || [];
  const nodes = g.nodes || [];
  const skins = g.skins || [];
  const anims = g.animations || [];
  const accessors = g.accessors || [];

  // body 命名落在 node 上：node.name === body_* 且 node.mesh 是有效索引
  const bodyNode = {};
  nodes.forEach((n, i) => {
    if (n.name && WANT.indexOf(n.name) >= 0 && n.mesh != null && meshes[n.mesh]) {
      bodyNode[n.name] = { node: n, mesh: meshes[n.mesh], nodeIndex: i };
    }
  });
  const missing = WANT.filter((name) => !bodyNode[name]);
  add(
    'C1 三个 body node 齐全（body_normal / body_happy / body_annoyed）',
    missing.length === 0,
    missing.length ? '缺少: ' + missing.join(' / ') : WANT.join(' / ') + ' 全部存在（命名在 node 上）',
  );
  const found = WANT.filter((name) => bodyNode[name]);
  const primOf = (name) => (bodyNode[name].mesh.primitives || [])[0] || {};
  const attrOf = (name) => Object.keys(primOf(name).attributes || {});

  // 2) 恰好 1 个 skin（同一套 Armature）
  add('C2 同一套 Armature（恰好 1 个 skin）', skins.length === 1, 'skin 数 = ' + skins.length + '（需 1）');

  // 3) 三个 body 的 mesh 都带 JOINTS_0 / WEIGHTS_0（蒙皮网格）
  const skinned = found.length === 3 && found.every((name) => {
    const a = attrOf(name);
    return a.includes('JOINTS_0') && a.includes('WEIGHTS_0');
  });
  add(
    'C3 三个 body 均为蒙皮网格（JOINTS_0 / WEIGHTS_0）',
    skinned,
    found.length === 3
      ? found.map((name) => name + '=[' + attrOf(name).join(',') + ']').join(' | ')
      : '前置条件不足（缺 body node）',
  );

  // 4) 三个 body node 指向同一 skin（运行时只切 visible，不重新 bind）
  const skinRefs = found.map((name) => bodyNode[name].node.skin);
  const sameSkin = found.length === 3 && skinRefs[0] != null && skinRefs.every((s) => s === skinRefs[0]);
  add(
    'C4 三个 body 指向同一 skin（只切 visible，不重新绑骨）',
    sameSkin,
    'node.skin = [' + skinRefs.map((s) => (s == null ? 'null' : s)).join(', ') + ']',
  );

  // 5) 三个 body 的 transform 未被单独改写（不应有 translation/rotation/scale 覆盖）
  const untouched = found.length === 3 && found.every((name) => {
    const n = bodyNode[name].node;
    return !n.translation && !n.rotation && !n.scale;
  });
  add(
    'C5 三个 body 的 position/rotation/scale 未改动',
    untouched,
    found.length === 3
      ? found.map((name) => {
          const n = bodyNode[name].node;
          return name + '=' + (n.translation || n.rotation || n.scale ? '有覆盖(!!)' : '原样');
        }).join(' | ')
      : '前置条件不足（缺 body node）',
  );

  // 6) 顶点数（信息项）：分别生成模型导致不同，用户已接受，不作为阻断
  const posCount = (name) => {
    const a = primOf(name).attributes;
    if (!a || a.POSITION == null || !accessors[a.POSITION]) return '?';
    return accessors[a.POSITION].count;
  };
  const counts = found.map(posCount);
  add(
    'C6 三个 body 顶点数（不同属已知代价，不阻断）',
    true,
    'POSITION count = [' + counts.join(', ') + ']' +
      (new Set(counts).size === 1 ? '（一致）' : '（不同，切换时可能有轻微变化，用户已接受）'),
    true,
  );

  // 7) 骨架规模沿用项目 24 joint
  const joints = skins.length === 1 ? (skins[0].joints || []).length : 0;
  add('C7 骨架 joint 数沿用项目 24 joint', joints >= MIN_JOINTS, 'joints = ' + joints + '（需 >= ' + MIN_JOINTS + '）');

  // 8) 骨架含 Head / neck / 双臂 + 双前臂（歪头 / 摇头 / 抱胸都要）
  const named = nodes.map((n) => n.name).filter(Boolean);
  const boneMiss = REQUIRED_BONES.filter((re) => !named.some((n) => re.test(n)));
  add(
    'C8 同一套 Head / neck / 双臂 / 双前臂',
    boneMiss.length === 0,
    boneMiss.length
      ? '缺少骨骼: ' + boneMiss.map((r) => r.source).join(' / ')
      : 'Head / neck / LeftArm / RightArm / LeftForeArm / RightForeArm 齐全（共 ' + named.length + ' 个命名节点）',
  );

  // 9) 有 walking 动画（同一套 Walk）
  const animNames = anims.map((a) => a.name || '(unnamed)');
  const walk = anims.find((a) => /walk/i.test(a.name || ''));
  add('C9 同一套 Walk（walking 动画存在）', Boolean(walk), 'animations = [' + animNames.join(', ') + ']');

  // 10) walk 动画通道目标落在该 skin joints 内，或落在骨架根节点（Armature 整体 TRS，合法）
  //     skin.skeleton 可能未声明（Blender 导出常见），此时按「名为 Armature 且 children 含 joints」识别根节点
  let walkOnSkin = false;
  let walkDetail = '无 walk 或无 skin';
  if (walk && skins.length === 1) {
    const jointSet = new Set(skins[0].joints || []);
    const skeletonRoot = skins[0].skeleton;
    const armRoot = nodes.findIndex((n) =>
      n && /^armature$/i.test(n.name || '') &&
      (n.children || []).some((c) => jointSet.has(c)));
    const isRoot = (t) => t === skeletonRoot || (armRoot >= 0 && t === armRoot);
    const targets = (walk.channels || []).map((c) => c.target && c.target.node).filter((n) => n != null);
    const inside = targets.filter((t) => jointSet.has(t) || isRoot(t)).length;
    walkOnSkin = targets.length > 0 && inside === targets.length;
    walkDetail = '通道目标 ' + targets.length + ' 个，落在 joints 内 ' +
      targets.filter((t) => jointSet.has(t)).length + ' 个、骨架根 ' +
      targets.filter((t) => !jointSet.has(t) && isRoot(t)).length + ' 个' +
      (armRoot >= 0 ? '（Armature=#' + armRoot + '）' : skeletonRoot != null ? '（skeleton=#' + skeletonRoot + '）' : '');
  }
  add('C10 Walk 动画作用于该骨架', walkOnSkin, walkDetail);

  // 11) 三个 body node 都挂在场景节点树内（可独立 toggle visible）
  const inScene = new Set();
  const visit = (i) => {
    if (i == null || inScene.has(i)) return;
    inScene.add(i);
    const n = nodes[i];
    if (n && n.children) n.children.forEach(visit);
  };
  (g.scenes || []).forEach((s) => (s.nodes || []).forEach(visit));
  const allInScene = found.length === 3 && found.every((name) => inScene.has(bodyNode[name].nodeIndex));
  add(
    'C11 三个 body 均挂到场景节点树（可只切 visible）',
    allInScene,
    found.map((name) => name + '=' + (inScene.has(bodyNode[name].nodeIndex) ? '在场景' : '未挂入')).join(' | '),
  );

  return checks;
}

function printChecks(title, checks) {
  console.log('=== ' + title + ' ===');
  for (const c of checks) {
    console.log('  ' + (c.info ? 'INFO' : c.ok ? 'PASS' : 'FAIL') + '  ' + c.name);
    console.log('        ' + c.detail);
  }
  const blocking = checks.filter((c) => !c.info);
  const passed = blocking.filter((c) => c.ok).length;
  console.log('  ---- 阻断判据通过 ' + passed + ' / ' + blocking.length + ' ----');
  return passed === blocking.length;
}

/** 内置合规结构，用于自检判据本身（不产生任何文件） */
function selfTestJson() {
  const jointNames = [
    'Hips', 'Spine', 'Spine1', 'Spine2', 'neck', 'Head', 'head_end', 'headfront',
    'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
    'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
    'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
    'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
  ];
  const nodes = jointNames.map((name) => ({ name })); // 0..23 是 joints
  const VERT = [1000, 1050, 980]; // 顶点数故意不同：已知代价，不阻断
  WANT.forEach((name, i) => nodes.push({ name, mesh: i, skin: 0 })); // 24,25,26 是三个 body node
  nodes.push({ name: 'Armature', children: [24, 25, 26, 0], scale: [0.01, 0.01, 0.01] }); // 27 = skeletonRoot
  const meshes = WANT.map((name, i) => ({
    name: 'Mesh_' + i,
    primitives: [{
      attributes: { POSITION: i * 5, NORMAL: i * 5 + 1, TEXCOORD_0: i * 5 + 2, JOINTS_0: i * 5 + 3, WEIGHTS_0: i * 5 + 4 },
    }],
  }));
  const accessors = [];
  for (let i = 0; i < WANT.length; i += 1) {
    accessors.push({ count: VERT[i] }, { count: VERT[i] }, { count: VERT[i] }, { count: VERT[i] }, { count: VERT[i] });
  }
  return {
    asset: { version: '2.0', generator: 'self-test' },
    nodes,
    meshes,
    skins: [{ name: 'Armature', joints: jointNames.map((_, i) => i), skeleton: 27 }],
    accessors,
    animations: [{
      name: 'walking_man',
      channels: [
        { target: { node: 0, path: 'translation' } },
        { target: { node: 5, path: 'rotation' } },
        { target: { node: 27, path: 'translation' } }, // Armature 根平移，合法
      ],
    }],
    scenes: [{ nodes: [27] }],
  };
}

function main() {
  const arg = process.argv[2];

  if (arg === '--self-test') {
    const ok = printChecks('自检：内置合规结构', checkGlbJson(selfTestJson()));
    process.exit(ok ? 0 : 1);
  }

  if (!arg) {
    console.log('用法: node scripts/check-mood-asset.js <path-to.glb>');
    console.log('      node scripts/check-mood-asset.js --self-test');
    console.log('');
    console.log('默认目标路径: ' + DEFAULT_TARGET);
    console.log('当前状态: ' + (fs.existsSync(DEFAULT_TARGET) ? '已存在（可校验）' : '尚未提供'));
    console.log('');
    console.log('需要的结构: 1 Armature(24 joint) + 1 skin + 3 个 body node');
    console.log('            (body_normal / body_happy / body_annoyed, 同 JOINTS_0/WEIGHTS_0)');
    console.log('            + 1 个 walking 动画作用于同一骨架。顶点数不同不阻断。');
    process.exit(2);
  }

  let g;
  try {
    g = parseGlb(arg);
  } catch (error) {
    console.error('读取失败: ' + error.message);
    process.exit(2);
  }
  const ok = printChecks(path.basename(arg), checkGlbJson(g));
  console.log(ok ? '结论: 合格，可接入。' : '结论: 不合格，请按 FAIL 项修正后重试。');
  process.exit(ok ? 0 : 1);
}

main();
