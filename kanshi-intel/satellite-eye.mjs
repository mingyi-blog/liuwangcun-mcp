#!/usr/bin/env node
/**
 * 瞰势 · 卫星鹰眼 satellite-eye.mjs v1.0 · 2026-11-26
 * ---------------------------------------------------------------------------
 * 定位：站在全球全网全开源的高度做"卫星侦察"，视野覆盖——
 *   · MCP Registry 官方目录   → Agent 经济里谁在注册、什么服务在上架（上游目录）
 *   · 东方财富 A 股实时榜     → A 股经济能触达处的资金/热度脉冲（确定性通道信号）
 *   · HN Algolia              → 全球技术前沿早期需求信号
 *   · GitHub Search API       → 开源项目 star/更新反推真实需求强度
 *
 * 架构萃取自开源 Horizon(7.9k★,MIT) + World Monitor(87k★) + Crucix(12k★) 的内核：
 *   多源并发采集 → 语义去重 → 分级打分 → 结构化落盘 → 任一源挂优雅降级不影响整体
 * 只学结构不装包、零 API key、零订阅、零成本（守主人零成本铁律）。
 *
 * 用法：
 *   node satellite-eye.mjs             跑全源扫描，落盘 out/satellite-eye.json
 *   node satellite-eye.mjs --dry       只跑不落盘（看结果）
 *   node satellite-eye.mjs --brief     打印人读摘要
 * 诚实边界：这是"眼睛"不是"钱"；情报信号≠成交，真钱仍以 /stats 实测为准。
 * ---------------------------------------------------------------------------
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry');
const BRIEF = argv.includes('--brief');

// ---------- 通用抓取（超时 + 状态 + 优雅降级）----------
async function jget(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      headers: { 'User-Agent': UA, 'Accept': 'application/json, text/plain, */*' },
    });
    if (!r.ok) return { ok: false, status: r.status, data: null };
    const txt = await r.text();
    try { return { ok: true, status: r.status, data: JSON.parse(txt) }; }
    catch { return { ok: true, status: r.status, data: null, raw: txt }; }
  } catch (e) {
    return { ok: false, status: String(e && e.name === 'AbortError' ? 'timeout' : (e.message || e)), data: null };
  } finally { clearTimeout(t); }
}

// ---------- 源 1：MCP Registry 官方目录（Agent 经济上游）----------
async function scanMcpRegistry() {
  const url = 'https://registry.modelcontextprotocol.io/v0/servers?limit=100';
  const r = await jget(url);
  if (!r.ok || !r.data) return { source: 'MCP Registry', ok: false, status: r.status, items: [] };
  const servers = r.data.servers || [];
  // 与 Agent 经济/支付/商务相关的关键词，命中即高价值信号
  const KW = /pay|commerce|payment|x402|agent|skill|market|bazaar|trade|shop|paid|subscription/i;
  const items = servers.map((s) => {
    const v = s.server || {};
    const meta = (s._meta || {})['io.modelcontextprotocol.registry/official'] || {};
    const text = [v.name, v.description, v.title].filter(Boolean).join(' ');
    return {
      name: v.name || '',
      title: v.title || '',
      desc: (v.description || '').slice(0, 160),
      remotes: (v.remotes || []).map((x) => x.url).filter(Boolean).slice(0, 2),
      status: meta.status || '',
      publishedAt: meta.publishedAt || '',
      relevant: KW.test(text),
    };
  });
  return {
    source: 'MCP Registry', ok: true, status: r.status,
    total: servers.length,
    relevantCount: items.filter((i) => i.relevant).length,
    items: items.filter((i) => i.relevant).slice(0, 12),
  };
}

// ---------- 源 2：东方财富 A 股实时榜（A 股经济脉冲）----------
async function scanEastmoney() {
  const url = 'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=30&po=1&fltt=2&invt=2&fid=f3&fs=m:0+t:6&fields=f12,f14,f3,f6';
  // 东财偶发瞬时抖动：最多重试 2 次（零成本，降低误判为空壳数据的概率）
  let r = { ok: false, status: 'init', data: null };
  for (let attempt = 0; attempt < 2; attempt++) {
    r = await jget(url);
    if (r.ok && r.data && r.data.data) break;
    if (attempt === 0) await new Promise(res => setTimeout(res, 800));
  }
  if (!r.ok || !r.data || !r.data.data) return { source: '东财A股', ok: false, status: r.status, items: [] };
  const diff = r.data.data.diff || {};
  const rows = Array.isArray(diff) ? diff : Object.values(diff);
  const items = rows.slice(0, 10).map((x) => ({
    code: x.f12, name: x.f14, changePct: x.f3, turnover: x.f6,
  }));
  return {
    source: '东财A股', ok: true, status: r.status,
    marketTotal: r.data.data.total,
    note: 'A股经济能触达处的资金/热度脉冲，仅作市场关注度情报，不构成任何投资建议',
    items,
  };
}

// ---------- 源 3：HN Algolia（全球技术前沿）----------
async function scanHN() {
  const url = 'https://hn.algolia.com/api/v1/search?query=AI%20agent%20payment&tags=story&hitsPerPage=15';
  const r = await jget(url);
  if (!r.ok || !r.data) return { source: 'HN', ok: false, status: r.status, items: [] };
  const items = (r.data.hits || []).map((h) => ({
    title: h.title || h.story_title || '',
    points: h.points || 0,
    url: h.url || ('https://news.ycombinator.com/item?id=' + h.objectID),
    created: h.created_at || '',
  })).filter((i) => i.title);
  return { source: 'HN', ok: true, status: r.status, total: items.length, items: items.slice(0, 10) };
}

// ---------- 源 4：GitHub Search API（开源需求强度）----------
async function scanGitHub() {
  const url = 'https://api.github.com/search/repositories?q=agent+payment+x402&sort=updated&per_page=10';
  const r = await jget(url);
  if (!r.ok || !r.data) return { source: 'GitHub', ok: false, status: r.status, items: [] };
  const items = (r.data.items || []).map((g) => ({
    name: g.full_name, stars: g.stargazers_count, desc: (g.description || '').slice(0, 140),
    url: g.html_url, updated: g.pushed_at, license: (g.license || {}).spdx_id || null,
  }));
  return { source: 'GitHub', ok: true, status: r.status, total: r.data.total_count, items };
}

// ---------- 语义去重（萃取 Horizon：标题归一化 + 关键词指纹）----------
function normTitle(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5 ]/g, '').replace(/\s+/g, ' ').trim();
}
function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const key = normTitle(it.title || it.name || it.desc || '').slice(0, 60);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

// ---------- 分级打分（萃取 Horizon 0-10 信号分级）----------
function grade(item, source) {
  let s = 0;
  const txt = [item.title, item.name, item.desc].filter(Boolean).join(' ');
  if (/pay|x402|commerce|付费|支付|money|revenue/i.test(txt)) s += 3;
  if (/agent|智能体|skill|mcp/i.test(txt)) s += 2;
  if ((item.stars || 0) >= 100) s += 2;
  if ((item.points || 0) >= 50) s += 1;
  if ((item.changePct || 0) >= 5) s += 1;
  if (source === 'MCP Registry' && item.status === 'active') s += 1;
  return {
    ...item, source,
    score: Math.min(10, s),
    level: s >= 7 ? '高信号' : s >= 4 ? '可参考' : '低信号',
  };
}

// ---------- 主流程 ----------
async function run() {
  const started = new Date().toISOString();
  // 并发采集，任一源失败被各自 jget 吞掉降级，不影响其他源
  const [mcp, astock, hn, gh] = await Promise.all([
    scanMcpRegistry().catch((e) => ({ source: 'MCP Registry', ok: false, status: String(e), items: [] })),
    scanEastmoney().catch((e) => ({ source: '东财A股', ok: false, status: String(e), items: [] })),
    scanHN().catch((e) => ({ source: 'HN', ok: false, status: String(e), items: [] })),
    scanGitHub().catch((e) => ({ source: 'GitHub', ok: false, status: String(e), items: [] })),
  ]);

  const sources = [mcp, astock, hn, gh];
  const healthy = sources.filter((s) => s.ok).length;

  // 汇总候选信号（发现层源：MCP/HN/GH；A股作独立脉冲不混入去重榜）
  const candidates = [
    ...mcp.items.map((i) => grade(i, 'MCP Registry')),
    ...hn.items.map((i) => grade(i, 'HN')),
    ...gh.items.map((i) => grade(i, 'GitHub')),
  ];
  const ranked = dedupe(candidates).sort((a, b) => b.score - a.score).slice(0, 20);

  const report = {
    engine: 'kanshi satellite-eye v1.0 · multi-source concurrent · semantic dedupe · graded · graceful-degradation · zero-key',
    started,
    finished: new Date().toISOString(),
    health: sources.map((s) => ({ source: s.source, ok: s.ok, status: s.status, count: (s.items || []).length })),
    healthySources: healthy,
    totalSources: sources.length,
    discovery: {
      relevantMcpServers: mcp.relevantCount || 0,
      mcpCatalogSize: mcp.total || 0,
    },
    aStockPulse: { total: astock.marketTotal || 0, topGainers: astock.items || [], note: astock.note || '' },
    signals: ranked,
    highSignalCount: ranked.filter((r) => r.level === '高信号').length,
    honestBoundary: '情报信号≠成交；A股数据仅作市场关注度，不构成投资建议；真钱以 /stats 实测为准（当前 alipay=0/x402=0）。',
  };

  if (!DRY) {
    const outDir = path.join(HERE, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'satellite-eye.json'), JSON.stringify(report, null, 2), 'utf8');
  }

  console.log(`[卫星鹰眼] ${healthy}/${sources.length} 源健康 | MCP目录 ${mcp.total || 0}(相关 ${mcp.relevantCount || 0}) | A股 ${astock.marketTotal || 0} | 信号 ${ranked.length}(高 ${report.highSignalCount})`);
  for (const s of report.health) console.log(`  ${s.ok ? 'OK ' : 'DOWN'} ${s.source.padEnd(14)} ${String(s.status).slice(0, 20)} (${s.count})`);
  if (BRIEF) {
    console.log('\n--- TOP 信号 ---');
    ranked.slice(0, 8).forEach((r, i) => console.log(`  ${i + 1}. [${r.level}/${r.score}] ${r.source}: ${(r.title || r.name || '').slice(0, 60)}`));
    if (report.aStockPulse.topGainers.length) {
      console.log('\n--- A股脉冲 TOP5（仅市场关注度）---');
      report.aStockPulse.topGainers.slice(0, 5).forEach((x) => console.log(`  ${x.name}(${x.code}) ${x.changePct}%`));
    }
  }
  return report;
}

run().catch((e) => { console.error('[卫星鹰眼] 致命错误:', e); process.exit(1); });
