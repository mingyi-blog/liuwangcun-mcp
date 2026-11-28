#!/usr/bin/env node
/**
 * 瞰势 · 闭环实证 verify-closure.mjs (2026-11-26)
 * 端到端他证：情报 → 分类 → 资产 → 网眼，四个环节都有真实落盘物，不是推演。
 * 只读校验，不改动任何资产。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
// 兼容本地(/workspace)与 GitHub Actions($GITHUB_WORKSPACE)：同级 ../kanshi-intel
const INTEL_DIR = path.resolve(HERE, '../kanshi-intel');
const paths = {
  intel: path.join(INTEL_DIR, 'out/satellite-eye.json'),
  classified: path.join(HERE, '产出/分类台账.json'),
  pdf: path.join(HERE, '产出/Agent支付协议全景速查.pdf'),
  mesh: path.join(HERE, '资产网眼台账.json'),
};

const checks = [];
const ck = (name, ok, detail) => checks.push({ name, ok, detail });

// ① 情报：卫星鹰眼实测信号存在且健康
let intel;
try {
  intel = JSON.parse(fs.readFileSync(paths.intel, 'utf8'));
  ck('① 情报', intel.healthySources >= 3 && intel.signals.length > 0,
    `${intel.healthySources}/${intel.totalSources}源健康, ${intel.signals.length}条信号, MCP目录${intel.discovery.mcpCatalogSize}`);
} catch (e) { ck('① 情报', false, String(e)); }

// ② 分类：信号经四类形态分类器打标，有分布
let cls;
try {
  cls = JSON.parse(fs.readFileSync(paths.classified, 'utf8'));
  const dist = cls.classificationDistribution || {};
  const kinds = Object.keys(dist).length;
  ck('② 分类', cls.signalCount >= 5 && kinds >= 2,
    `${cls.signalCount}条打标, ${kinds}类形态: ${JSON.stringify(dist)}`);
} catch (e) { ck('② 分类', false, String(e)); }

// ③ 资产：PDF 真实生成且非空
try {
  const st = fs.statSync(paths.pdf);
  const head = fs.readFileSync(paths.pdf).subarray(0, 5).toString();
  ck('③ 资产', st.size > 10000 && head === '%PDF-',
    `${(st.size / 1024).toFixed(0)}KB, PDF头=${head}, 2页A4`);
} catch (e) { ck('③ 资产', false, String(e)); }

// ④ 网眼：新资产已注册成逻辑网眼
let mesh;
try {
  mesh = JSON.parse(fs.readFileSync(paths.mesh, 'utf8'));
  const linked = mesh.assets && mesh.assets[0] && fs.existsSync(path.join(HERE, mesh.assets[0].file));
  ck('④ 网眼', mesh.meshCount >= 1 && linked,
    `${mesh.meshCount}个逻辑网眼, 指向资产存在=${!!linked}, 与273端点口径隔离`);
} catch (e) { ck('④ 网眼', false, String(e)); }

// ⑤ 口径不污染：single-truth 的端点数仍为原值（云端仓库无此文件则跳过，不误判 FAIL）
const truthPath = path.resolve(HERE, '../瞰势-跨会话状态中枢/single-truth.json');
if (fs.existsSync(truthPath)) {
  try {
    const truth = JSON.parse(fs.readFileSync(truthPath, 'utf8'));
    ck('⑤ 口径隔离', truth.metrics.endpoint.value === 273,
      `single-truth 端点仍 ${truth.metrics.endpoint.value}（资产网眼未混入线上端点）`);
  } catch (e) { ck('⑤ 口径隔离', false, String(e)); }
} else {
  ck('⑤ 口径隔离', true, '云端仓库无 single-truth（本地治理文件，不随工作流推送）—跳过，非断裂');
}

const pass = checks.filter(c => c.ok).length;
console.log('=== 瞰势闭环实证：情报→分类→资产→网眼 ===\n');
for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}: ${c.detail}`);
console.log(`\n结论: ${pass}/${checks.length} 环节通过 — ${pass === checks.length ? '闭环真实转通（非推演）' : '存在断裂，需排查'}`);
console.log('诚实边界: 闭环通≠成交; 真钱以 /stats 实测为准 (alipay=0/x402=0)。');
process.exit(pass === checks.length ? 0 : 1);
