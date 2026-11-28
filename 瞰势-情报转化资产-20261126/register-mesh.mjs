#!/usr/bin/env node
/**
 * 瞰势 · 逻辑网眼注册器 register-mesh.mjs (2026-11-26)
 * 读批量资产台账，把新品类资产登记成逻辑网眼（去重、只增不删）。
 * 与 endpoints-registry.json 的 273 线上端点口径隔离，不污染 single-truth。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
const LEDGER = path.join(HERE, '产出/批量资产台账.json');
const MESH = path.join(HERE, '资产网眼台账.json');

function main() {
  if (!fs.existsSync(LEDGER)) { console.log('REGISTER_FAIL 无批量资产台账'); return; }
  const batch = JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
  let reg = { schema: 'kanshi-asset-mesh-registry v1.0', generatedAt: batch.generatedAt, note: '逻辑资产网眼台账——与273线上端点口径隔离，不计入覆盖门禁，不污染single-truth。', closureChain: '卫星鹰眼→分类→批量造资产→逻辑网眼→网更宽', assets: [], meshCount: 0, principle: '每转一圈资产+网眼递增；宁精勿滥，市场信号为0的品类不造不注册。' };
  if (fs.existsSync(MESH)) reg = JSON.parse(fs.readFileSync(MESH, 'utf8'));

  const existing = new Set((reg.assets || []).map(a => a.file));
  let added = 0;
  for (const p of batch.products) {
    if (existing.has(p.file)) continue;
    reg.assets.push({
      meshId: `AM-${String(reg.assets.length + 1).padStart(3, '0')}`,
      name: p.file.replace('.pdf', ''),
      file: `产出/${p.file}`,
      bytes: p.bytes,
      registeredAt: batch.generatedAt,
      status: '待上架测水温',
      honestBoundary: '上架≠被搜到≠有人买≠回钱；真钱以/stats实测为准',
    });
    added++;
  }
  reg.meshCount = reg.assets.length;
  reg.generatedAt = batch.generatedAt;
  fs.writeFileSync(MESH, JSON.stringify(reg, null, 2), 'utf8');
  console.log(`REGISTER_OK 新增${added}个逻辑网眼，累计${reg.meshCount}个（与273端点口径隔离）`);
}

main();
