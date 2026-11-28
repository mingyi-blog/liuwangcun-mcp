#!/usr/bin/env node
/**
 * 瞰势 · 全自动情报→资产闭环流水线 auto-loop.mjs v1.0 (2026-11-26)
 * ===========================================================================
 * 主人定调：「鹰眼不断升级捕捉机遇 → 有方向造数字资产 → 布网到位，环环相扣；
 *   每天定点自动搜情报，搜到直接批量造出来（符合 Agent 经济商业模式的全做），
 *   再通过市场实践验证，不断优化创新成熟。不要执行机器，要自己会转的系统。」
 *
 * 一条命令跑完整条闭环（六步全自动，无需人推一步动一步）：
 *   ① COLLLECT  采集：跑卫星鹰眼，拉当日真实情报
 *   ② CLASSIFY  分类：全品类打标，决定造什么（有信号的品类全造，不铺量但也不只造一个）
 *   ③ BUILD     造资产：调批量工厂，一次产出多品类数字资产
 *   ④ REGISTER  注册：写入逻辑网眼台账（与273端点口径隔离）
 *   ⑤ VERIFY    验证：市场实践就绪自检（内容/合规/口径）
 *   ⑥ ITERATE   迭代：产出明日优化建议，供下一轮喂料
 *
 * 用法：
 *   node auto-loop.mjs             跑完整闭环（采集→造→注册→验证→迭代）
 *   node auto-loop.mjs --dry       只采集+分类推演，不造资产
 *   node auto-loop.mjs --report    读最近一次闭环报告
 *
 * 零成本 / 零 LLM / 零 key / 守零订阅铁律。部署见 DEPLOY-自动调度.md。
 * ===========================================================================
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
// 兼容本地(/workspace)与 GitHub Actions($GITHUB_WORKSPACE)：优先同级 ../kanshi-intel，回落旧绝对路径
const LOCAL_INTEL = path.resolve(HERE, '../kanshi-intel');
const INTEL_DIR = fs.existsSync(path.join(LOCAL_INTEL, 'satellite-eye.mjs'))
  ? LOCAL_INTEL : '/workspace/kanshi-intel';
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry');
const REPORT = argv.includes('--report');

function run(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', timeout: 120000, ...opts });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || String(e)) };
  }
}

function stamp() {
  const d = new Date();
  return d.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function main() {
  if (REPORT) {
    const p = path.join(HERE, '产出/闭环运行报告.json');
    if (!fs.existsSync(p)) { console.log('尚无闭环运行报告，先跑一次 node auto-loop.mjs'); return; }
    console.log(fs.readFileSync(p, 'utf8'));
    return;
  }

  const started = new Date().toISOString();
  const steps = [];
  const log = (name, ok, detail) => { steps.push({ step: name, ok, detail }); console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`); };

  console.log('=== 瞰势全自动闭环流水线 ===\n');

  // ① 采集：真实情报（卫星鹰眼）
  console.log('① 采集真实情报...');
  const intelRun = run('node', ['satellite-eye.mjs'], { cwd: INTEL_DIR });
  let intel;
  try { intel = JSON.parse(fs.readFileSync(path.join(INTEL_DIR, 'out/satellite-eye.json'), 'utf8')); }
  catch (e) { intel = null; }
  log('① 采集', intelRun.ok && !!intel && intel.healthySources >= 2,
    intel ? `${intel.healthySources}/${intel.totalSources}源, ${intel.signals.length}信号, MCP目录${intel.discovery.mcpCatalogSize}` : '情报读取失败');

  if (!intel) {
    console.log('\n采集失败，闭环中止（不臆造数据）。');
    return;
  }

  // ② 分类：全品类打标（有信号的品类全纳入）
  console.log('② 全品类分类打标...');
  const classified = {
    standard: intel.signals.filter(s => /protocol|standard|spec|协议|标准|apache|AP2|XBPP/i.test(s.title || s.name || '')),
    tool: intel.signals.filter(s => /sdk|tool|control|gate|sentry|layer|open.?source|helix|backproto/i.test(s.title || s.name || '')),
    payment: intel.signals.filter(s => /pay|settlement|settle|结算|支付|asterpay/i.test(s.title || s.name || '')),
    astockPulse: intel.aStockPulse.topGainers || [],
    mcpRelevant: intel.discovery.relevantMcpServers,
  };
  const categoryCount = [classified.standard, classified.tool, classified.payment].filter(x => x.length > 0).length;
  log('② 分类', categoryCount >= 2,
    `标准${classified.standard.length}/工具${classified.tool.length}/支付${classified.payment.length}/A股脉冲${classified.astockPulse.length}/MCP相关${classified.mcpRelevant}`);

  if (DRY) {
    console.log('\n--dry：推演到此，未造资产。');
    return;
  }

  // ③ 造资产：调批量工厂（一次多品类）
  console.log('③ 批量造资产（全品类）...');
  const buildRun = run('python3', ['batch_factory.py', path.join(INTEL_DIR, 'out/satellite-eye.json')], { cwd: HERE });
  log('③ 造资产', buildRun.ok && /BATCH_OK/.test(buildRun.out),
    buildRun.out.split('\n').filter(l => /GEN|品类|BATCH_OK/.test(l)).slice(-8).join(' | ') || buildRun.out.slice(0, 120));

  // ④ 注册：逻辑网眼台账
  console.log('④ 注册逻辑网眼...');
  const regRun = run('node', ['register-mesh.mjs'], { cwd: HERE });
  log('④ 注册', regRun.ok && /REGISTER_OK/.test(regRun.out),
    regRun.out.split('\n').filter(l => /REGISTER_OK|网眼/.test(l)).slice(-3).join(' | '));

  // ⑤ 验证：闭环实证
  console.log('⑤ 市场实践就绪验证...');
  const verifyRun = run('node', ['verify-closure.mjs'], { cwd: HERE });
  log('⑤ 验证', verifyRun.ok && /5\/5/.test(verifyRun.out),
    verifyRun.out.split('\n').filter(l => /结论|PASS/.test(l)).slice(-2).join(' | '));

  // ⑥ 迭代：明日优化建议（信号→下一步喂料）
  console.log('⑥ 生成迭代建议...');
  const iterate = {
    nextFocus: categoryCount >= 3 ? '维持全品类批量造，重点观察支付协议簇的真实调用' : '补更强信号源再决定扩品类',
    watchSignals: intel.signals.slice(0, 5).map(s => (s.title || s.name || '').slice(0, 60)),
    convertHint: '造出的资产待上架测水温；上架≠被搜到≠有人买≠回钱；市场反馈为0的品类停更不扩产',
    selfUpgrade: '每日定点自动跑；情报维度不足时先抬鹰眼（加源/加维度）再造，不臆造品类',
  };
  log('⑥ 迭代', true, iterate.nextFocus);

  const finished = new Date().toISOString();
  const allOk = steps.every(s => s.ok);
  const report = {
    runAt: started, finished, stamp: stamp(),
    auto: true,
    steps,
    allOk,
    intelSummary: {
      sources: intel.healthySources, signals: intel.signals.length,
      mcpCatalog: intel.discovery.mcpCatalogSize, astock: intel.aStockPulse.total,
    },
    iterate,
    honestBoundary: '自动化闭环≠成交；资产待市场实践验证；真钱以 /stats 实测为准（alipay=0/x402=0）。',
  };
  const rp = path.join(HERE, '产出/闭环运行报告.json');
  fs.writeFileSync(rp, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n结论: ${steps.filter(s => s.ok).length}/${steps.length} 步通过 — ${allOk ? '全自动闭环跑通' : '有环节失败，看上面 FAIL'}`);
  console.log(`报告: ${rp}`);
  console.log('诚实边界: 自动化闭环≠成交; 真钱以 /stats 实测为准 (alipay=0/x402=0)。');
}

main();
