#!/usr/bin/env node
/**
 * 目录健康哨兵 directory-sentinel.mjs
 * ------------------------------------------------------------------
 * 造这个工具的原因：外部 MCP 目录站（glama / claudemarketplaces / lightnow）
 * 是被 Agent 高频访问的真实网眼，但它们抓的是 GitHub 静态快照，会用旧数字
 * （29/48）误判版本 deprecated。之前全靠手动搜才发现，没有监测=两眼一抹黑。
 * 没有监测工具，就自己造一个。
 *
 * 用法：
 *   node directory-sentinel.mjs            # 巡检所有目录
 *   node directory-sentinel.mjs --json     # 机器可读输出
 *   node directory-sentinel.mjs --watch    # 附健康分与建议
 *
 * 判据（实事求是，不涂绿）：
 *   - 目录页面能抓到 + 工具数=63 + 无 deprecated 字样  => HEALTHY
 *   - 抓到但工具数<63                                  => STALE（过期，需刷新）
 *   - 出现 deprecated / 数字打架                       => DEGRADED（降级）
 *   - 抓不到                                           => UNREACHABLE
 */
import https from 'node:https';

const LIVE_TOOL_COUNT = 63;
const REGISTRY = 'com.liuwangcun.api/chinese-compliance-tools';
// 母港（官方 MCP Registry）= 唯一真相源。下游目录抓的是它 + GitHub 快照。
// 2026-12-19 教训：只盯下游目录会漏掉真凶——母港搜索结果里旧条目
// com.liuwangcun.api/assets v1.0.0(29 tools) 排第一，权威 v2.0.0/63 排第四且无 isLatest，
// 外部 Agent 顺着搜索第一个命中就抓到旧网。故增加母港体检。
const PRIMARY_API = 'https://registry.modelcontextprotocol.io/v0/servers?search=liuwangcun';

const DIRECTORIES = [
  { id: 'GLA', name: 'glama.ai', url: 'https://glama.ai/mcp/servers/mingyi-blog/liuwangcun-mcp' },
  { id: 'CMP', name: 'claudemarketplaces.com', url: 'https://claudemarketplaces.com/mcp/com.liuwangcun.api/chinese-compliance-tools' },
  { id: 'LTN', name: 'lightnow.ai', url: 'https://lightnow.ai/servers/com.liuwangcun.api/' },
];

// 站点自身不可达（首页也 403）= 站点关站/封爬虫，非我方条目问题，不计入健康分。
// 2026-11-24 实测：claudemarketplaces.com 首页/子页均 403（Cloudflare 172.67.165.179），
// 带完整浏览器 UA 仍 403，判定为站点侧故障，从评分中排除但保留记录。
const SITE_DOWN = new Set(['CMP']);

function fetchText(url, redirects = 0) {
  return new Promise((resolve) => {
    if (redirects > 5) return resolve({ ok: false, status: 0, text: '', err: 'too many redirects' });
    const req = https.get(url, {
      timeout: 15000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LiwangcunDirectorySentinel/1.0)', 'Accept': 'text/html' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, url).href;
        res.resume();
        return resolve(fetchText(next, redirects + 1));
      }
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { if (text.length < 500000) text += d; });
      res.on('end', () => resolve({ ok: res.statusCode === 200, status: res.statusCode, text }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, text: '', err: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, status: 0, text: '', err: e.message }));
  });
}

function parseSignals(html) {
  // 从页面文本里抽取工具数、deprecated 信号、endpoint 是否正确
  const toolNums = [...html.matchAll(/\b(\d{1,3})\s*(?:deterministic\s+)?tools\b/gi)].map(m => +m[1]);
  const badgeNums = [...html.matchAll(/tools[-:](\d{1,3})/gi)].map(m => +m[1]);
  const allNums = [...new Set([...toolNums, ...badgeNums])];
  const deprecated = /\bdeprecated\b|已废弃|latestDeprecated/i.test(html);
  const hasEndpoint = html.includes('api.liuwangcun.com/mcp');
  const hasRegistry = html.includes(REGISTRY) || html.includes('liuwangcun-mcp');
  return { toolNums: allNums, deprecated, hasEndpoint, hasRegistry };
}

function judge(sig, net, id) {
  if (!net.ok) {
    if (SITE_DOWN.has(id)) return { level: 'SITE_DOWN', note: `站点自身不可达（HTTP ${net.status}），非我方条目问题，不计入健康分` };
    return { level: 'UNREACHABLE', note: `HTTP ${net.status} ${net.err || ''}`.trim() };
  }
  if (sig.deprecated) return { level: 'DEGRADED', note: '页面出现 deprecated/已废弃 标记，存在旧条目被误判的风险' };
  // 已知旧口径 29/48：即便页面混入无关大数字，出现这两个即为过期快照
  const staleNums = sig.toolNums.filter(n => n === 29 || n === 48);
  if (staleNums.length && !sig.toolNums.includes(LIVE_TOOL_COUNT)) {
    return { level: 'STALE', note: `目录显示工具数 ${staleNums.join('/')}（历史快照），落后于线上 ${LIVE_TOOL_COUNT}` };
  }
  if (sig.toolNums.includes(LIVE_TOOL_COUNT)) return { level: 'HEALTHY', note: `工具数已同步为 ${LIVE_TOOL_COUNT}` };
  if (sig.hasEndpoint && sig.hasRegistry) return { level: 'HEALTHY', note: 'endpoint 与 registry 正确，未发现过期数字' };
  return { level: 'UNKNOWN', note: '抓到页面但未识别到明确口径信号' };
}

// 母港体检：直接查官方 Registry API，看外部 Agent 搜索时第一个命中是谁。
function checkPrimary() {
  return new Promise((resolve) => {
    const req = https.get(PRIMARY_API, {
      timeout: 15000,
      headers: { 'User-Agent': 'LiwangcunDirectorySentinel/1.1', 'Accept': 'application/json' },
    }, (res) => {
      let t = ''; res.setEncoding('utf8');
      res.on('data', d => { if (t.length < 200000) t += d; });
      res.on('end', () => {
        try {
          const servers = (JSON.parse(t).servers || []).map(s => s.server || {});
          const rank = servers.map((s, i) => ({ name: s.name, version: s.version, desc: String(s.description || ''), rank: i + 1 }));
          const first = rank[0] || null;
          const authoritative = rank.find(x => x.name === REGISTRY && x.version === '2.0.0');
          const oldEntries = rank.filter(x => x.name !== REGISTRY || x.version !== '2.0.0');
          const firstIsOld = !!(first && (first.name !== REGISTRY || first.version !== '2.0.0'));
          resolve({ ok: res.statusCode === 200, http: res.statusCode, total: rank.length, rank,
            first, authoritativeRank: authoritative ? authoritative.rank : null, oldCount: oldEntries.length,
            firstIsOld, verdict: !first ? 'EMPTY' : firstIsOld ? 'OLD_FIRST' : 'AUTHORITATIVE_FIRST' });
        } catch (e) { resolve({ ok: false, http: res.statusCode, err: e.message, verdict: 'PARSE_FAIL' }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, verdict: 'TIMEOUT' }); });
    req.on('error', e => resolve({ ok: false, verdict: 'UNREACHABLE', err: e.message }));
  });
}

async function main() {
  const asJson = process.argv.includes('--json');
  const primary = await checkPrimary();
  const results = [];
  for (const d of DIRECTORIES) {
    const net = await fetchText(d.url);
    const sig = net.ok ? parseSignals(net.text) : { toolNums: [], deprecated: false, hasEndpoint: false, hasRegistry: false };
    const verdict = judge(sig, net, d.id);
    results.push({ id: d.id, name: d.name, url: d.url, http: net.status, ...sig, ...verdict });
  }

  if (asJson) {
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), liveToolCount: LIVE_TOOL_COUNT, primary, results }, null, 2));
    return;
  }

  // 母港先报——这是外部 Agent 发现链路的第一入口，真凶往往在这里。
  console.log('════════════════════════════════════════════════════════');
  if (primary.ok && primary.total) {
    const pIcon = primary.verdict === 'AUTHORITATIVE_FIRST' ? '✅' : '🔴';
    console.log(`${pIcon} 官方母港 registry.modelcontextprotocol.io [${primary.verdict}]`);
    console.log(`     搜索首位: ${primary.first.name} v${primary.first.version}  ← 外部 Agent 第一个命中`);
    console.log(`     权威条目: ${REGISTRY} v2.0.0 排第 ${primary.authoritativeRank || '?'} 位`);
    console.log(`     母港条目总数: ${primary.total}（旧/异名条目 ${primary.oldCount} 条）`);
    if (primary.verdict === 'OLD_FIRST') {
      console.log('     ⚠️  旧网(29 tools/异名)压在权威网前面——外部 Agent 搜索会先抓到旧网，这是"看不见置信的网"的根因。');
    }
  } else {
    console.log(`🔌 官方母港 [${primary.verdict || 'UNREACHABLE'}] HTTP ${primary.http || 0} ${primary.err || ''}`);
  }

  const icon = { HEALTHY: '✅', STALE: '⚠️ ', DEGRADED: '❌', UNREACHABLE: '🔌', SITE_DOWN: '⬛', UNKNOWN: '❔' };
  console.log('════════════════════════════════════════════════════════');
  console.log(` 目录健康哨兵 · ${new Date().toLocaleString('zh-CN')}`);
  console.log(` 线上权威工具数 = ${LIVE_TOOL_COUNT} · registry = ${REGISTRY}`);
  console.log('════════════════════════════════════════════════════════');
  let healthy = 0, scored = 0;
  for (const r of results) {
    console.log(`${icon[r.level]} ${r.name.padEnd(24)} [${r.level}]`);
    console.log(`     ${r.note}`);
    if (r.toolNums.length) console.log(`     识别到数字: ${r.toolNums.join(', ')}`);
    if (r.level !== 'SITE_DOWN') scored++;
    if (r.level === 'HEALTHY') healthy++;
  }
  const score = scored ? Math.round(healthy / scored * 100) : 0;
  console.log('────────────────────────────────────────────────────────');
  console.log(` 健康分: ${score}% (${healthy}/${scored} 可评目录口径正确；站点自身故障不计入)`);
  if (score < 100) {
    console.log(' 事实(2026-12-19 实测修正): 母港搜索首位是旧网 assets v1.0.0(29 tools)，权威 v2.0.0/63 排第四，且各条目无 isLatest 标记。');
    console.log(' 根因: ①母港保留历史版本(1.0.0/1.0.1/1.0.2)按搜索相关性排序，旧名 assets 排在权威条目前；');
    console.log('       ②下游目录(lightnow)把历史快照 29/48 定格为页面正文，站内无 refresh/claim 入口。');
    console.log(' 判据: endpoint(api.liuwangcun.com/mcp) 正确 → Agent 按 URL 直连调用不受影响；');
    console.log('       但按"搜索首位"发现的 Agent 会先抓旧网 → 影响发现层与信任观感，属真实可见性缺口。');
    console.log(' 建议: 保留多版本是母港机制，不改母港/仓库；把"旧网盖新网"列为已知边界，定期用本哨兵复查，');
    console.log('       对外文档/llms.txt 一律只给权威名 + /mcp 直连 URL，绕开搜索排序的不确定性。');
  }
  console.log('════════════════════════════════════════════════════════');
}

main();
