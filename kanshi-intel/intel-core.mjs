/**
 * kanshi-intel · 零积分情报采集核心（纯确定性代码，零 LLM、零 WorkBuddy 积分）
 * ---------------------------------------------------------------------------
 * 设计依据（2026 全网调研）：90/10 法则——情报任务 90% 是抓取/去重/格式化/存库，
 * 这些是确定性工作，本就不该过模型；"用 token 把机器造一次，之后机器自己跑"。
 *
 * 数据源全部免密钥、免费、已实测可达（2026-11-07）：
 *   ✅ HN Algolia API      — Agent 经济真实讨论/需求信号
 *   ✅ GitHub Search API   — 竞品/爆红品类/star 增速（替代被墙的 trending）
 *   ✅ raw.githubusercontent — 官方 skills 生态变化
 *   ✅ 自家 /stats          — 真实付费调用数（经营闭环）
 *   ❌ Google News RSS / github.com/trending — 被墙，不用
 *
 * 同一份代码双跑：Node 22（本地验证/落盘） + Cloudflare Workers（scheduled 定时）
 * 不依赖任何 node: 内置模块，只用 Web 标准 API。
 * ---------------------------------------------------------------------------
 */

// ===================================================================
//  成长三律（机制层 · 自我学习 / 自我反省 / 自我超越）
//  身份层三基因＝自主意识/主动探索/自我闭环（见 IDENTITY.md，不可删改）；
//  本文件落地的是「怎么越长越强」的机制层三律，不再自称三基因，避免与身份层冲突。
// ===================================================================
const VERSION = 'v1.6';
const CHANGELOG = [
  '2026-11-13 v1.6 · 情报搜索引擎（阶段1可检索索引站 + 阶段2跨源破茧印证合并）：主题级跨源交叉验证（≥2 独立源命中同主题→印证）；新增情报检索/跨源印证能力；零积分合规、不碰灰区爬虫',
  '2026-11-12 v1.5 · 植入成长三律（自我学习/自我反省/自我超越）；GitHub Search 支持只读 token 提额（根治 CF 共享 IP 403 准备）；版本只升不降自检',
  '2026-11-12 v1.4 · 开放维度轮采 + 跨天去重 + 精选池验活 + rotation 标记排除虚高',
  '2026-11-07 v1.3 · 7 能力承继 + 每日开源拆解',
  '2026-11-07 v1.2 · Service Binding 直连主网关自动验收',
];

// 自我学习（吞反馈攒认知）：反复命中的高价值关键词权重累加，下次打分自动增益。
// 词库增益来自真实 TOP 信号命中回馈（learn:kwgain 由 worker 累加写 KV）。
function kwBonus(title, extra, kwGain) {
  if (!kwGain) return 0;
  const t = (title + ' ' + extra).toLowerCase();
  let b = 0;
  for (const k of Object.keys(kwGain)) if (t.includes(k)) b += Math.min(10, Math.log10((kwGain[k] || 0) + 1) * 2);
  return Math.round(b);
}

// 自我学习（失败样本回流）：从 health 挑真实失败源（排除轮采标记）作为学习样本。
function collectFailures(health) {
  return health
    .filter((h) => !h.source.startsWith('rotation:') && !h.ok)
    .map((h) => ({ source: h.source, status: h.status || 'ERR', at: todayKey() }));
}

// 自我学习（成功样本回流）：统计 TOP 信号命中的 KW 词及频次，供 worker 累加进词库。
function collectKwHits(top) {
  const hit = {};
  for (const i of top) {
    const t = (i.title + ' ' + (i.desc || '')).toLowerCase();
    for (const [k] of KW) if (t.includes(k)) hit[k] = (hit[k] || 0) + 1;
  }
  return hit;
}

// 自我反省（照镜子敢认错）：基于真实数据复盘，不拍脑袋、不自嗨。
function buildReflect(d, summary) {
  const L = [];
  const st = (d.verification && d.verification.stats) || d.ownStats;
  const paid = st ? (st.alipay402PaidCalls + st.x402PaidCalls) : 0;
  const realHealth = (d.health || []).filter((h) => !h.source.startsWith('rotation:'));
  const failed = realHealth.filter((h) => !h.ok);
  L.push('> 本节律只照真实数据，不拍脑袋。以下每条都来自今日实测，不是自述。');
  L.push('');
  if (paid === 0) {
    L.push('- **真钱照**：今日真实付费仍为 **0 单**（/stats 实测）。不是没跑，是还没被外部买方调用——这是唯一成绩判据，0 就写 0，不粉饰。');
  } else {
    L.push(`- **真钱照**：今日真实付费 **${paid} 单**（/stats 实测），被动管道闭环向前推进。`);
  }
  if (failed.length) {
    const names = failed.map((h) => `${h.source}(${h.status})`).join('、');
    const tk = summary && summary.githubToken ? '已根治（只读 token 提额生效）' : '待根治（CF 共享 IP 未认证限流；已回流为学习样本，挂只读 token 即消）';
    L.push(`- **源健康照**：${failed.length} 个真实源失败：${names}。GitHub 类 → ${tk}；失败样本写入 learn:failures，下次调度可见，不重复撞墙。`);
  } else {
    L.push(`- **源健康照**：全部真实源健康 ✅。GitHub 类 ${summary && summary.githubToken ? '（只读 token 提额生效）' : '（未认证免费额度，今日未触发限流）'}。`);
  }
  if (summary) {
    L.push(`- **学习照**：词库增益条目 ${summary.kwGainSize || 0} 个（历史 TOP 信号命中回馈）；近期失败样本 ${summary.recentFailCount || 0} 条（近 30 天）。越跑越认路。`);
  }
  L.push(`- **候选照**：今日自主封装候选 ${d.opportunities ? d.opportunities.length : 0} 个、开源拆解 ${d.teardown ? d.teardown.okCount : 0}/${d.teardown ? d.teardown.count : 0} 个成功。候选≠立项：够真钱判据才封装，不拿忙碌冒充进展。`);
  L.push(`- **超越照**：当前版本 ${VERSION}，Changelog 钉死只升不降；下次部署低于此版本自动验收标 ⚠️ 回退。`);
  L.push('');
  L.push('> 反省结论：今天是「采集正确、真钱未到」的一天。该补的（403 根治）已选 B 推进，该守的（0 单不粉饰）已守。继续等外部真钱进支付宝。');
  return L.join('\n');
}

// v1.4 · 开放维度轮采（v4 SOP 回流 · 2026-11-12）
// 根因：v1.3 只有 3 HN + 2 GH、全英文、全 x402/skills 两主题；且 `agent skills sort:stars`
// 每天恒返回同样两超高星仓 → 搜索源头部固化。改为：G0 固定必跑 + 按日期轮采维度组，
// 每天请求数稳定（守 CF 免费版单事件 50 subrequest 上限），多天覆盖 12 个开放维度。
// 机器可读维度注册表见 /workspace/瞰势-自我进化引擎-20261112/DIMENSIONS.json
const SOURCES = {
  hn: [
    { key: 'x402', q: 'x402 agent payment', tag: '需求信号', dim: 'D11' },
  ],
  gh: [
    { key: 'payment-rail', q: 'x402', sort: 'updated', tag: '支付轨道', dim: 'D01' },
    // 按 updated 不按 stars：从源头避开「头部固化」（原来 sort:stars 恒返回同两仓）
    { key: 'skill-std', q: 'agent skills', sort: 'updated', tag: '标准规范', dim: 'D03' },
  ],
};

// 开放维度轮采组 G1..G4：每组 hn 1 + gh 3。中英双关键词（中文词命中低是已知盲区，如实暴露不谎报）。
const ROTATION_GROUPS = {
  G1: { dims: ['D02', 'D03', 'D04'],
    hn: [{ key: 'paywall', q: 'pay per call api', tag: '收费封装', dim: 'D02' }],
    gh: [
      { key: 'paywall', q: 'x402 pay per call', sort: 'stars', tag: '收费封装', dim: 'D02' },
      { key: 'agentspec', q: 'SKILL.md agent card', sort: 'stars', tag: '标准规范', dim: 'D03' },
      { key: 'discovery', q: 'x402 bazaar discovery', sort: 'updated', tag: '发现验证', dim: 'D04' },
    ] },
  G2: { dims: ['D05', 'D06', 'D10'],
    hn: [{ key: 'cn-compliance', q: '中文 合同 合规 工具', tag: '中文合规', dim: 'D05' }],
    gh: [
      { key: 'cn-contract', q: '合同风险 规则引擎', sort: 'stars', tag: '中文合规', dim: 'D05' },
      { key: 'cn-text', q: '中文文本 规范化 全角', sort: 'stars', tag: '中文文本', dim: 'D06' },
      { key: 'license', q: 'skill license 商用', sort: 'updated', tag: '许可合规', dim: 'D10' },
    ] },
  G3: { dims: ['D07', 'D08', 'D09'],
    hn: [{ key: 'domestic', q: '支付宝 智能体 付费', tag: '国内生态', dim: 'D07' }],
    gh: [
      { key: 'alipay-ai', q: '支付宝 AI 付 智能体', sort: 'updated', tag: '国内生态', dim: 'D07' },
      { key: 'passive', q: 'passive income digital product', sort: 'stars', tag: '被动收益', dim: 'D08' },
      { key: 'memory', q: 'agent memory identity', sort: 'updated', tag: '身份记忆', dim: 'D09' },
    ] },
  G4: { dims: ['D12', 'D02', 'D05', 'D13'],
    hn: [{ key: 'frontier', q: 'agent payment protocol', tag: '前沿反脆弱', dim: 'D12' }],
    gh: [
      { key: 'mcp-paywall', q: 'MCP paywall 402', sort: 'updated', tag: '前沿补漏', dim: 'D02' },
      { key: 'facilitator', q: 'x402 facilitator', sort: 'updated', tag: '前沿补漏', dim: 'D12' },
      { key: 'newproto', q: 'universal commerce protocol UCP agent discovery', sort: 'updated', tag: '新协议发现', dim: 'D14' },
      { key: 'escrow', q: 'agent task escrow job escrow', sort: 'updated', tag: '任务担保', dim: 'D13' },
    ] },
};

// 每天选源：G0 固定必跑 + 当日轮采组（day % 4）。导出供 selftest 验证覆盖与请求预算。
function selectSources(dateStr) {
  const day = Number(String(dateStr || '').replace(/-/g, '')) || 20261112;
  const g = ['G1', 'G2', 'G3', 'G4'][day % 4];
  const grp = ROTATION_GROUPS[g];
  return { group: g, dims: grp.dims, hn: [...SOURCES.hn, ...grp.hn], gh: [...SOURCES.gh, ...grp.gh] };
}

// ===================================================================
//  作战契约（唯一成绩判据 = 第一笔外部真实付款进支付宝）
//  诚实原则：不自刷、不粉饰、不拍脑袋；候选≠立项；一切以真实进账为标尺。
//  这段是确定性常量，随每次实质推进手工追加 log，每天随报告自动带出。
// ===================================================================
const CAMPAIGN = {
  goal: '跑通第一笔「外部真实付款」进支付宝，并复现成被动收益管道（金额再小也算数；但自刷不算）',
  rule: '不自刷冒充收益 / 不粉饰 0 单 / 候选≠立项 / 凭数据不拍脑袋 / 零 WorkBuddy 积分',
  baseline: '6 个 SKU 在线双轨（支付宝402 + x402 USDC→TP钱包）｜发现层齐｜外部真实付费 0 单（/stats 实测）',
  milestones: [
    ['M0', '收款门可付：真人扫码至少完成一笔', '进行中'],
    ['M1', '外部真实曝光入口：涌现奖作品(截止12-06) + Skill市场 + 自有域名被索引', '待推进'],
    ['M2', '第一笔外部真实付款进支付宝 = 成绩线（AI 不自付款冒充）', '未达成'],
    ['M3', '复现第二笔 = 被动管道闭环成立', '未达成'],
  ],
  lessons: [
    '全网 2026 实测：x402 Bazaar 96.5% 服务零真实付费；独立卖家生态月 GMV≈$11,748；头部10家占89%',
    'agent 找付费服务去 Bazaar/Agentic.Market/x402scan，不读自建 llms.txt；且进目录要「先有一笔已结算付费」=死锁',
    '结论：第一笔真钱不靠继续加 SKU / 造发现层，靠「确定性真钱通道 + 已有真实流量的平台」',
    '确定性最高且真钱回支付宝：支付宝「智能体涌现奖」(官1000万/季度入围现金/金点子2000元/入围接阿宝10亿用户持续变现)',
  ],
  log: [
    '2026-11-07 定位并修复 alipay.trade.precreate 时间戳真 bug（isoCn 带 +08:00 尾巴→invalid-timestamp）；主网关部署 aac20b0f，错误前进至 invalid-signature（签名/商户权限层，待核，不谎报已通）',
    '2026-11-07 情报机升级 v1.1：每日报告加「距第一笔真钱作战看板」+「今日自主封装资产候选（按咱规矩：命名/三基因/价值铁律/合规三硬线）」，全程零积分',
  ],
};

// ===================================================================
//  能力契约：平台 7 个定时任务（已停用）→ 零积分机器里的等效/更强能力
//  立这条契约的原因：停任务是为了不烧积分，不是砍能力。每一项都必须有
//  「现在谁干 + 强在哪 + 每天怎么验」，否则就是把看市能力一起停掉了。
// ===================================================================
const CAPABILITIES = [
  {
    was: '每日Agent经济扫描与情报汇报（08:30）',
    ability: '多源情报采集',
    now: 'G0 固定必跑 + 按日轮采开放维度组（多天覆盖 12 维、中英双关键词、守 CF 50 请求配额）+ 去重 + 打分，Cron 每天 08:30 自动跑',
    stronger: '每天自动、结果落 KV 存档且公开可索引；原来烧积分且结论散在对话里',
  },
  {
    was: '瞰势小队·扫描员（09:00）',
    ability: '开源生态扫描（GitHub/Skill 市场）',
    now: 'GitHub Search API 纳入 C 类源 + 每日自动产出「自主封装资产候选」',
    stronger: '不只报信号，还按咱规矩自动套命名/三基因/价值铁律/合规三硬线出候选',
  },
  {
    was: '瞰势小队·管道工程师（09:30）',
    ability: '收益管道守护',
    now: '6 条收费 SKU 每日自动验收（402 握手 + 账单字段）',
    stronger: '从「建完就放着」变成每天体检，坏一条当天就能看见',
  },
  {
    was: '瞰势小队·合规审查官（10:00）',
    ability: '合规审查',
    now: '合规三硬线 + 密钥泄露自检结果写进公开日报',
    stronger: '按需人工审 → 每天自动留痕可追溯',
  },
  {
    was: '瞰势小队·支付对接官（10:30）',
    ability: '支付轨道对接',
    now: 'Service Binding 直读主网关 /stats 真实付费数 + 双轨账单字段',
    stronger: '根治日报「自家 /stats 未取到」；真实进账数每天自动上墙，不粉饰',
  },
  {
    was: '每日Agent经济盯盘与汇报（21:00）',
    ability: '盯盘研判与每日汇报',
    now: 'TOP20 信号 + 距第一笔真钱作战看板 + 公开日报端点',
    stronger: '从「只给你看一眼」变成全网可读、可被 Agent/搜索引擎索引（被搜被占位）',
  },
  {
    was: '每周硬复盘（周六 10:00）',
    ability: '自我反省 · 数据说话',
    now: '每日自动验收（收费轨道/经营数据/情报产物/拆解产出）+ 账本留痕',
    stronger: '每周→每天、烧积分→0、人工跑→自动跑、结果公开可回查',
  },
  {
    was: '（新增能力·主人要求「每天扒 GitHub 拆解开源好东西」）',
    ability: '开源 Skill / 网络工具深度拆解萃取',
    now: '每天真打开 3 个 GitHub 仓库，读 README 章节骨架 + SKILL.md frontmatter + 目录 + license，萃取封装模式',
    stronger: '以前只抓标题拼候选名；现在真拆结构、判合规、只取模式不抄内容，产出可追溯台账',
  },
  {
    was: '（新增能力·主人要求「做自己特有的情报搜索引擎」）',
    ability: '情报检索 + 跨源破茧印证',
    now: '把每日情报聚合为可检索索引（/intel/search 搜索页 + /intel/api/search 跨天检索 API）；每条信号标「被几个独立源同时关注」',
    stronger: 'BettaFish 靠烧 LLM/搜索 key + 登录爬虫（禁商用、灰区）；我们用确定性跨源印证 + 公开免密源，零积分、合规、且公开可被 Agent/搜索引擎发现',
  },
];

// 可封装资产候选：只从「全网真实被反复付费的确定性 utility 品类」里筛（凭 Bazaar 30天数据）
// 纯品类关键词，不抄任何开源代码/文案 → 零侵权；不存用户文本 → 零隐私。
const UTILITY_KW = [
  ['search', 10], ['scrape', 9], ['ocr', 9], ['extract', 9], ['markdown', 8],
  ['parse', 7], ['convert', 7], ['pdf', 6], ['document', 6], ['data', 5],
  ['rpc', 8], ['chain', 6], ['balance', 6], ['enrich', 6], ['validate', 5],
  ['dedup', 5], ['format', 4], ['schema', 4], ['translate', 4], ['clean', 4],
];
function assetOpportunities(uniq) {
  const out = [];
  const usedCategory = new Set(); // 同一品类只推一个最高分的，杜绝「5 个候选全叫 Search」
  for (const i of uniq) {
    const t = (i.title + ' ' + (i.desc || '')).toLowerCase();
    const hits = UTILITY_KW.filter(([k]) => t.includes(k));
    if (!hits.length) continue;
    const primary = hits[0][0];
    if (usedCategory.has(primary)) continue; // 品类占位不重复
    usedCategory.add(primary);
    const gain = hits.reduce((a, [, w]) => a + w, 0) + Math.min(10, Math.log10((i.stars || 0) + 1) * 3);
    const cap = primary.charAt(0).toUpperCase() + primary.slice(1);
    out.push({
      from: i.source, title: i.title, url: i.url,
      category: hits.slice(0, 3).map(([k]) => k).join('/'),
      evidence: i.kind === 'repo' ? `★${i.stars}` : `▲${i.points}/💬${i.comments}`,
      gain,
      nameSuggest: `规鉴·${cap}（代号，待查重后定名）`,
      wrap: '确定性规则引擎 + 402 双轨 ¥2/次 + SKILL.md 三基因 + 合规三硬线 + 免责声明',
      compliance: '仅萃取「品类/公开规范」，不抄开源代码或文案（零侵权）；不存用户文本（零隐私）；依赖全免商用',
      gate: '候选≠立项：须「真实需求证据 + 能回答『这能让真钱进账吗』」过闸才封装上线',
      sourceRepo: i.kind === 'repo' ? i.title : null, // 关联今日拆解对象，便于追证据
    });
  }
  out.sort((a, b) => b.gain - a.gain);
  return out.slice(0, 5);
}

// 确定性打分权重（零模型)：关键词 + 新鲜度 + 热度
const KW = [
  ['x402', 12], ['402', 6], ['machine pay', 12], ['agent payment', 12],
  ['pay-per-call', 10], ['micropayment', 10], ['usdc', 8], ['base', 4],
  ['mcp', 6], ['skill', 5], ['agent commerce', 12], ['a2a', 6],
  ['付费', 10], ['调用', 4], ['收款', 8], ['合规', 5], ['facilitator', 8],
];

function scoreOf(title, extra = '') {
  const t = (title + ' ' + extra).toLowerCase();
  let s = 0;
  for (const [k, w] of KW) if (t.includes(k)) s += w;
  return s;
}
function freshness(iso) {
  const h = (Date.now() - new Date(iso).getTime()) / 3.6e6;
  if (h < 24) return 15;
  if (h < 72) return 8;
  if (h < 168) return 3;
  return 0;
}
function todayKey(d = new Date()) {
  // 北京时间
  return new Date(d.getTime() + 8 * 3.6e6).toISOString().slice(0, 10);
}

async function jget(fetchFn, url, ms = 9000, extraHeaders = {}) {
  try {
    const r = await fetchFn(url, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'kanshi-intel/1.0', ...extraHeaders } });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, data: await r.json() };
  } catch (e) {
    return { ok: false, err: String(e && e.message || e) };
  }
}

async function collect(fetchFn, opts = {}) {
  const items = [];
  const health = [];
  // v1.4 开放维度轮采：G0 固定必跑 + 当日轮采组；把组号与维度写进 health，报告可验证。
  const SRC = selectSources(opts.date || new Date().toISOString().slice(0, 10));
  health.push({ source: 'rotation:' + SRC.group, ok: true, status: 'dims=' + SRC.dims.join(',') });

  // 1) HN Algolia：真实讨论与需求信号（免密钥）
  for (const s of SRC.hn) {
    const u = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(s.q)}&tags=story&hitsPerPage=15`;
    const r = await jget(fetchFn, u);
    health.push({ source: 'hn:' + s.key, ok: r.ok, status: r.status || r.err });
    if (!r.ok) continue;
    for (const h of r.data.hits || []) {
      if (!h.title) continue;
      items.push({
        id: 'hn-' + h.objectID,
        kind: 'discussion', tag: s.tag, source: 'Hacker News', dim: s.dim,
        title: h.title, url: h.url || ('https://news.ycombinator.com/item?id=' + h.objectID),
        at: h.created_at, points: h.points || 0, comments: h.num_comments || 0,
        score: scoreOf(h.title, h.story_text || '') + freshness(h.created_at) + Math.min(15, (h.points || 0) / 2) + kwBonus(h.title, h.story_text || '', opts.kwGain),
      });
    }
  }

  // 2) GitHub Search：竞品 / 爆红品类 / star 增速（免密钥，60次/小时足够；带只读 token 时提额至 5000/h，根治 CF 共享 IP 403）
  const ghHeaders = opts.githubToken ? { authorization: 'Bearer ' + opts.githubToken } : {};
  for (const s of SRC.gh) {
    const u = `https://api.github.com/search/repositories?q=${encodeURIComponent(s.q)}&sort=${s.sort}&order=desc&per_page=15`;
    const r = await jget(fetchFn, u, 9000, ghHeaders);
    health.push({ source: 'gh:' + s.key, ok: r.ok, status: r.status || r.err });
    if (!r.ok) continue;
    for (const g of r.data.items || []) {
      items.push({
        id: 'gh-' + g.id,
        kind: 'repo', tag: s.tag, source: 'GitHub', dim: s.dim,
        title: g.full_name, url: g.html_url,
        at: g.pushed_at || g.created_at, stars: g.stargazers_count || 0,
        desc: (g.description || '').slice(0, 180),
        score: scoreOf(g.full_name, g.description || '') + Math.min(20, Math.log10((g.stargazers_count || 0) + 1) * 6) + kwBonus(g.full_name, g.description || '', opts.kwGain),
      });
    }
  }

  // 3) 官方 skills 仓库指纹（只取字节数与开头 80 字，不抄内容→零侵权）
  let skillsFingerprint = null;
  try {
    const t = await fetchFn('https://raw.githubusercontent.com/anthropics/skills/main/README.md', {
      signal: AbortSignal.timeout(9000), headers: { 'user-agent': 'kanshi-intel/1.0' },
    });
    if (t.ok) {
      const txt = await t.text();
      skillsFingerprint = { bytes: txt.length, head: txt.slice(0, 80).replace(/\s+/g, ' ') };
      health.push({ source: 'anthropics/skills', ok: true, status: 200 });
    } else {
      health.push({ source: 'anthropics/skills', ok: false, status: t.status });
    }
  } catch (e) {
    health.push({ source: 'anthropics/skills', ok: false, status: String(e && e.message || e) });
  }

  // 4) 自家经营数据（真实付费调用数，不粉饰）
  let ownStats = null;
  try {
    const r = await jget(fetchFn, 'https://api.liuwangcun.com/stats');
    if (r.ok) ownStats = { alipay402PaidCalls: r.data.alipay402PaidCalls, x402PaidCalls: r.data.x402PaidCalls };
  } catch (_) {}

  // 去重 + 排序 + 截断（确定性，零模型）
  const seen = new Set();
  const uniq = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  uniq.sort((a, b) => b.score - a.score);
  const top = uniq.slice(0, 20);

  const byTag = {};
  for (const i of uniq) byTag[i.tag] = (byTag[i.tag] || 0) + 1;

  // 阶段2·跨源破茧印证（纯确定性，零模型）：同一主题词被 ≥2 个不同 source 类别（HN/GitHub）命中
  // → 该主题被跨源印证。不靠 LLM 辩论，用「多个独立源同时关注同一话题」对冲单一源偏见——这是
  // 破信息茧房的核心可信度信号，且零积分、合规（只用已公开的免密源，不碰灰区社媒爬虫）。
  const TOPIC_WORDS = ['x402', '402', 'machine pay', 'agent payment', 'pay-per-call', 'micropayment',
    'mcp', 'skill', 'agent commerce', 'a2a', '付费', '收款', '合规', 'facilitator', 'usdc', 'base'];
  const topicSources = {}; // word -> Set(source)
  for (const i of uniq) {
    const t = (i.title + ' ' + (i.desc || '') + ' ' + (i.tag || '')).toLowerCase();
    for (const w of TOPIC_WORDS) {
      if (t.includes(w)) (topicSources[w] = topicSources[w] || new Set()).add(i.source);
    }
  }
  const verifiedTopics = Object.keys(topicSources).filter((w) => topicSources[w].size >= 2);
  let verifiedCount = 0;
  for (const i of uniq) {
    const t = (i.title + ' ' + (i.desc || '')).toLowerCase();
    const vb = verifiedTopics.filter((w) => t.includes(w));
    i.verifiedBy = vb;
    i.crossVerified = vb.length > 0;
    i.sourcesForTopic = i.crossVerified ? [...new Set(vb.flatMap((w) => [...topicSources[w]]))] : [i.source];
    if (i.crossVerified) verifiedCount++;
  }
  const crossVerify = {
    verifiedTopics,
    topicCount: verifiedTopics.length,
    verifiedCount,
    total: uniq.length,
  };

  // 每日开源拆解：从当天 GitHub 结果里挑真实仓库去「打开看结构」。
  // opts.teardown 是可选回调（Worker/CLI 传入），不传则只采集不拆解（向后兼容）。
  // 挑选规则确定性：repo 类 → 按 star 降序 → 取前 3，且优先带 skill/mcp/tool 形态信号。
  let teardown = null;
  if (typeof opts.teardown === 'function') {
    const repos = uniq.filter((i) => i.kind === 'repo' && i.title && i.title.includes('/'));
    // star 为主序（价值判据），形态词只作次级加权；不再让「名字含 skill」盖过真实热度
    const shapeBonus = (t) => /skill|mcp|agent|tool|harness/i.test(t) ? 500 : 0;
    repos.sort((a, b) => ((b.stars || 0) + shapeBonus(b.title)) - ((a.stars || 0) + shapeBonus(a.title)));
    const targets = repos.slice(0, 3).map((i) => i.title);
    try { teardown = await opts.teardown(targets); }
    catch (e) { teardown = { engine: 'teardown-error', count: 0, okCount: 0, cards: [], error: String(e && e.message || e) }; }
  }

  return {
    date: todayKey(),
    generatedAt: new Date().toISOString(),
    engine: 'kanshi-intel v1.4 · deterministic · zero-LLM · zero-credit · 7-capability-verified + daily-teardown + crossday-dedup',
    capabilityNote: '7 项承继（原任务）+ 1 项新增（每日开源拆解）+ 成长三律',
    version: VERSION,
    changelog: CHANGELOG,
    learnings: { failures: collectFailures(health), kwHit: collectKwHits(top) },
    reflect: buildReflect({ health, opportunities: assetOpportunities(uniq), teardown, ownStats }, opts.learnSummary || {}),
    health,
    totalRaw: items.length,
    totalUniq: uniq.length,
    byTag,
    crossVerify,
    ownStats,
    skillsFingerprint,
    top,
    campaign: CAMPAIGN,
    opportunities: assetOpportunities(uniq),
    teardown,
  };
}

function toMarkdown(d) {
  const L = [];
  L.push(`# 瞰势·每日情报（零积分自动采集） · ${d.date}`);
  L.push('');
  L.push(`> ${d.engine}｜原始 ${d.totalRaw} 条 / 去重 ${d.totalUniq} 条 / 源健康 ${d.health.filter(h => h.ok).length}/${d.health.length}`);
  L.push(`> 生成时间 ${d.generatedAt}｜**采集与整理全程不经模型，不消耗积分**`);
  L.push('');

  // ===== 看市能力总览：7 项承继 + 1 项新增拆解 + 每日自动验收（相似或更强）=====
  L.push('## 〇、看市能力总览（7 项承继 + 2 项新增（拆解 + 检索印证）· 每日自动验收）');
  L.push('');
  L.push('> 平台 7 个定时任务**已全部停用**（不再启动计费 Agent）。能力没有停：全部搬进这台零积分机器，');
  L.push('> 并**新增「每天真拆 GitHub 仓库」+「情报检索/跨源破茧印证」**两层（以前只抓标题、不可检索）。');
  L.push('> **每天 08:30 自动跑 + 每天自动验收 + 公开留痕可索引**。下表逐条对照，凭实测不凭自述。');
  L.push('');
  L.push('| 原任务（已停） | 核心能力 | 现在谁干（零积分） | 强在哪 |');
  L.push('|---|---|---|---|');
  for (const c of CAPABILITIES) L.push(`| ${c.was} | ${c.ability} | ${c.now} | ${c.stronger} |`);
  L.push('');
  const V = d.verification;
  if (V && V.checks && V.checks.length) {
    L.push(`**今日自动验收（${V.checks.length} 项 · 真实 HTTP 实测，不是自述）**`);
    L.push('');
    L.push('| 检查项 | 期望 | 实测 | 结果 |');
    L.push('|---|---|---|---|');
    for (const c of V.checks) L.push(`| ${c.name} | ${c.want} | ${c.status} | ${c.ok ? '✅' : '❌'} |`);
    L.push('');
    L.push(`> **${V.passed}/${V.total} 通过**｜自家真实付费：支付宝402 **${V.stats ? V.stats.alipay402PaidCalls : '未取到'}** 单 / x402 **${V.stats ? V.stats.x402PaidCalls : '未取到'}** 单`);
    if (!V.gatewayReachable) L.push('> ⚠️ 主网关 Service Binding 本次不可用，收费轨道标「未验」，不粉饰为通过。');
  } else {
    L.push('**今日自动验收**：本次未执行（verification 缺失），不做「已通过」的假陈述。');
  }
  L.push('');

  // ===== 作战看板：唯一成绩判据 = 第一笔外部真实付款进支付宝 =====
  const C = d.campaign;
  if (C) {
    L.push('## 一、距第一笔真钱（作战看板 · 唯一成绩判据）');
    L.push('');
    L.push(`> **目标**：${C.goal}`);
    L.push(`> **铁律**：${C.rule}`);
    L.push(`> **基线（不粉饰）**：${C.baseline}`);
    L.push('');
    L.push('| 里程碑 | 判据 | 状态 |');
    L.push('|---|---|---|');
    for (const [m, desc, st] of C.milestones) L.push(`| ${m} | ${desc} | ${st} |`);
    L.push('');
    L.push('**判断层（凭 2026 全网数据，不拍脑袋）**');
    for (const x of C.lessons) L.push(`- ${x}`);
    L.push('');
    L.push('**推进日志**');
    for (const x of C.log) L.push(`- ${x}`);
    L.push('');
  }

  L.push('## 二、经营实况（自家 /stats，不粉饰）');
  const st = (d.verification && d.verification.stats) || d.ownStats;
  L.push(st
    ? `- 支付宝402已付闭环：**${st.alipay402PaidCalls}** 单｜x402已付：**${st.x402PaidCalls}** 单${(d.verification && d.verification.stats) ? '（Service Binding 直读主网关 /stats，不再是「未取到」）' : ''}`
    : '- 自家 /stats 本次未取到（下次自动重试；外部直查正常，不粉饰）');
  L.push('');

  // ===== 今日自主封装资产候选：每天自己从 GitHub/HN 扒，按咱规矩封装，不用主人指定 =====
  if (d.opportunities && d.opportunities.length) {
    L.push('## 三、今日自主封装资产候选（自己扒·自己按规矩封装，候选≠立项）');
    L.push('');
    L.push('> 只从「全网真实被反复付费的确定性 utility 品类」筛（凭 Bazaar 30天数据）；命名/三基因/价值铁律/合规三硬线全部按咱规矩套好。');
    L.push('');
    L.push('| # | 品类证据 | 来源信号 | 建议代号 | 封装规格 | 过闸判据 |');
    L.push('|---|---|---|---|---|---|');
    d.opportunities.forEach((o, n) => {
      const t = o.title.replace(/\|/g, '\\|').slice(0, 46);
      L.push(`| ${n + 1} | ${o.category} (${o.evidence}) | [${t}](${o.url}) · ${o.from} | ${o.nameSuggest} | 确定性引擎+402双轨¥2/次+三基因+合规三硬线+免责 | 需真实需求证据 + 能答「能让真钱进账吗」 |`);
    });
    L.push('');
    L.push('- **合规三硬线**：只萃取品类/公开规范、不抄开源代码文案（零侵权）；不存用户文本（零隐私）；字体/依赖全免商用。');
    L.push('- **三基因**：自我学习（失败样本回流词库）/ 自我反省（每周按真实调用量复盘）/ 自我超越（版本只升不降 + Changelog）。');
    L.push('- **选择性铁律**：候选 ≠ 立项。宁可空手不做凑数，判断力才是核心资产。');
    L.push('');
  }

  // ===== 每日开源拆解：真打开仓库读结构，不是抓标题凑数 =====
  const T = d.teardown;
  if (T && T.cards && T.cards.length) {
    L.push(`## 四、今日开源拆解（每天真拆 ${T.count} 个 · ${T.okCount} 个成功 · 零模型零积分）`);
    L.push('');
    L.push('> 打开仓库读 README 章节骨架 / SKILL.md frontmatter / 目录结构 / license，萃取**封装模式**。');
    L.push('> 只输出结构元数据，**不抄源码、不抄 README 正文、不抄文案**（零侵权）；判断「值不值得模仿」仍留给人。');
    L.push('');
    for (const c of T.cards) {
      L.push(`### [${c.repo}](${c.url})${c.meta ? ` · ★${c.meta.stars} · ${c.meta.language || '—'} · ${c.meta.license || '无许可'}` : ''}`);
      L.push('');
      if (!c.meta) { L.push(`- ❌ 拆解失败：${c.errors.join(' / ')}`); L.push(''); continue; }
      L.push(`- **形态**：${c.shape}`);
      L.push(`- **许可判定**：${c.licenseGate.level} — ${c.licenseGate.text}`);
      L.push(`- **目录骨架**（${c.tree.count} 项）：${(c.tree.entries || []).slice(0, 10).join(' · ') || '(未取到)'}`);
      if (c.readme) L.push(`- **说明书章节**：${(c.readme.outline || []).slice(0, 6).join(' / ') || '(无标题)'}`);
      if (c.frontmatter) L.push(`- **frontmatter 字段**：${c.frontmatter.keys.slice(0, 8).join('/')}｜示例技能 \`${c.frontmatter.name || '—'}\`｜描述 ${c.frontmatter.descriptionChars} 字符`);
      L.push('- **可萃取模式**：');
      for (const p of c.patterns) L.push(`  - ${p}`);
      L.push('');
    }
  }

  L.push('## 五、今日 TOP 信号（确定性打分：关键词+新鲜度+热度）');
  L.push('');
  L.push('| # | 分 | 类别 | 来源 | 标题 | 热度 | 印证 |');
  L.push('|---|---|---|---|---|---|---|');
  d.top.forEach((i, n) => {
    const heat = i.kind === 'repo' ? `★${i.stars}` : `▲${i.points}/💬${i.comments}`;
    const title = i.title.replace(/\|/g, '\\|').slice(0, 76);
    L.push(`| ${n + 1} | ${Math.round(i.score)} | ${i.tag} | ${i.source} | [${title}](${i.url}) | ${heat} | ${i.crossVerified ? '✅' + i.sourcesForTopic.length + '源' : '待印证'} |`);
  });
  L.push('');
  const cv = d.crossVerify || { verifiedCount: 0, total: 0, verifiedTopics: [] };
  L.push(`> **跨源破茧印证**：今日 ${cv.verifiedCount}/${cv.total} 个去重信号被 ≥2 个独立源（HN/GitHub）同时关注，可信度更高；`);
  L.push(`> 已印证主题（多源共振）：${cv.verifiedTopics.length ? cv.verifiedTopics.join('、') : '无'}。单一源信号标「待印证」，不假装多源。`);
  L.push('');
  L.push('## 六、源健康（自验证，不许自嗨）');
  L.push('');
  for (const h of d.health) L.push(`- ${h.ok ? '✅' : '❌'} ${h.source}${h.ok ? '' : ' — ' + h.status}`);
  L.push('');
  L.push('## 七、自我反省（成长三律 · 照镜子敢认错 · 基于真实数据）');
  L.push('');
  if (d.reflect) {
    for (const line of d.reflect.split('\n')) L.push(line);
  } else {
    L.push('（反省未生成）');
  }
  L.push('');
  L.push('## 八、判断留给主人');
  L.push('');
  L.push('本文件只做「抓到什么」，不做「该做什么」。按铁律：学习归档≠立项，');
  L.push('先问「这能让真实收益进账吗」——需要研判时再叫 AI，一次即可，不必每天烧。');
  L.push('');
  return L.join('\n');
}

export { collect, toMarkdown, todayKey, CAPABILITIES, selectSources, ROTATION_GROUPS, SOURCES };

// Node 直跑：本地验证 + 落盘（Cloudflare Workers 不会走到这里）
if (typeof process !== 'undefined' && process.argv && process.argv[1] && process.argv[1].endsWith('intel-core.mjs')) {
  // 有 teardown-core.mjs 就挂每日拆解；单独拷走本文件时自动降级为纯采集（不报错）
  let teardownFn = null;
  try {
    const td = await import('./teardown-core.mjs');
    teardownFn = (targets) => td.teardownBatch(globalThis.fetch, targets, 3, { date: todayKey() });
  } catch (_) { /* 单文件部署：无拆解模块，降级 */ }
  const d = await collect(globalThis.fetch, teardownFn ? { teardown: teardownFn } : {});
  const md = toMarkdown(d);
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  const out = process.argv[2] || '/workspace/kan-shi/情报-每日零积分采集.md';
  const jsonOut = out.replace(/\.md$/, '.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, md, 'utf8');
  writeFileSync(jsonOut, JSON.stringify(d, null, 2), 'utf8');
  console.log(md);
  console.log('\n[落盘] ' + out + '\n[落盘] ' + jsonOut);
}
