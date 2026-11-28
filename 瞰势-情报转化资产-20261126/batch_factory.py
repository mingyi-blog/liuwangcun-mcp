# -*- coding: utf-8 -*-
"""
瞰势 · 批量资产工厂 batch_factory.py (2026-11-26)
读卫星鹰眼真实信号，一次批量造多个品类的数字资产（不是一个）。
主人定调：符合 Agent 经济商业模式的品类，有信号就全造，市场实践再筛。
复用已验证工厂：weasyprint + Noto CJK 可商用字体 + 原创内容 + 合规声明。
用法: python3 batch_factory.py <satellite-eye.json 路径>
"""
import json, os, sys, datetime
from weasyprint import HTML

HERE = os.path.dirname(os.path.abspath(__file__))
INTEL_DIR = os.path.normpath(os.path.join(HERE, '..', 'kanshi-intel'))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(INTEL_DIR, 'out', 'satellite-eye.json')
BASE = os.path.join(HERE, '产出')
os.makedirs(BASE, exist_ok=True)
TODAY = datetime.date.today().isoformat()

CSS = """
@page { size: A4; margin: 16mm 14mm;
  @bottom-center { content: "瞰势·情报转化资产  原创整理·AI辅助排版  ·  " counter(page); font-family:"Noto Sans CJK SC"; font-size:8pt; color:#888; } }
* { box-sizing: border-box; }
body { font-family:"Noto Sans CJK SC","Noto Serif CJK SC",sans-serif; color:#1a1a1a; font-size:10.5pt; line-height:1.7; margin:0; }
h1 { font-size:20pt; color:#1a3a5c; margin:0 0 2mm; }
h2 { font-size:13pt; color:#1a3a5c; border-left:4px solid #2b5d8a; padding-left:3mm; margin:6mm 0 3mm; }
.sub { color:#6b7280; font-size:9.5pt; margin-bottom:4mm; }
.tag { display:inline-block; background:#eef3f8; color:#2b5d8a; padding:1mm 3mm; border-radius:2mm; font-size:8.5pt; margin-right:2mm; }
.box { background:#f7f9fb; border:1px solid #dde5ec; border-radius:2mm; padding:3mm 4mm; margin:3mm 0; }
table { width:100%; border-collapse:collapse; margin:3mm 0; font-size:9pt; }
th { background:#1a3a5c; color:#fff; padding:2mm; text-align:left; }
td { border:1px solid #dde5ec; padding:2mm; vertical-align:top; }
ul,ol { margin:2mm 0 2mm 5mm; padding:0; }
li { margin:1mm 0; }
.tip { background:#fffaf0; border-left:3px solid #d99a2b; padding:2mm 3mm; margin:3mm 0; font-size:9.5pt; }
.small { font-size:8.8pt; color:#555; }
"""

def build(name, body, sub):
    html = f"<html><head><meta charset='utf-8'><style>{CSS}</style></head><body><h1>{name}</h1><div class='sub'>{sub}</div>{body}</body></html>"
    p = os.path.join(BASE, name + '.pdf')
    HTML(string=html).write_pdf(p)
    print(f'GEN  {name} -> {os.path.getsize(p)//1024}KB')
    return p

def short(t):
    t = t.replace('Show HN:', '').strip()
    for sep in [' – ', ' - ', ':']:
        if sep in t: t = t.split(sep)[0].strip()
    return t[:50]

def main():
    with open(SRC, encoding='utf-8') as f:
        d = json.load(f)
    hn = d['signals']
    mcp = d['discovery']
    astock = d['aStockPulse']
    made = []

    # ---- 品类1：内容订阅·协议速查（标准规范类）----
    std = [r for r in hn if any(k in (r.get('title') or '').lower() for k in ['protocol','standard','apache','ap2','xbpp','spec'])]
    rows = ''.join(f'<tr><td>{i}</td><td><b>{short(r["title"])}</b></td><td>{r["source"]}</td><td>{r.get("score",0)}</td></tr>' for i, r in enumerate(std or hn[:6], 1))
    body = f"""
<div><span class="tag">内容订阅</span><span class="tag">协议速查</span><span class="tag">{TODAY}</span></div>
<div class="box">公开信号的原创归类整理，供独立开发者参考。不构成投资建议。</div>
<h2>协议速查表</h2>
<table><tr><th>#</th><th>协议/项目</th><th>来源</th><th>信号分</th></tr>{rows}</table>
<div class="tip">这是"情报指引造资产"的产物：信号来自当日卫星鹰眼实测，非臆造。市场反馈为0的品类停更不扩产。</div>
<div class="small">合规：原创整理／协议名为公开事实／Noto CJK 字体 SIL OFL 可商用／无第三方图片／AI辅助排版已声明。</div>
"""
    made.append(build('Agent经济-协议速查', body, f'内容订阅品类 · 批量产出 · {TODAY}'))

    # ---- 品类2：设计素材·术语闪卡（游戏互动类）----
    terms = ['MCP','A2A','x402','AP2','XBPP','Agent Card','402握手','确定性工具','MCP Registry','PaySentry']
    defs = [
        'Model Context Protocol，AI 调用外部工具的开放标准',
        'Agent-to-Agent，智能体之间发现与协作的协议',
        '用 HTTP 402 实现机器付费：先问价、再付钱、后交付',
        'Google 的 AI Agent 支付协议（当日实测信号）',
        'Apache 2.0 的 Agent 支付治理开放标准（当日实测信号）',
        '智能体的标准 JSON 名片：声明身份、能力、调用方式',
        '请求→402+支付要求→带凭证重试→200 交付',
        '规则明确零幻觉的能力，区别于大模型生成',
        'MCP 官方服务注册目录，Agent 经济最上游',
        '开源 Agent 支付控制面（当日实测信号）',
    ]
    cards = ''.join(f'<tr><td><b>{t}</b></td><td>{df}</td></tr>' for t, df in zip(terms, defs))
    body = f"""
<div><span class="tag">游戏互动</span><span class="tag">可打印闪卡</span><span class="tag">10张</span></div>
<div class="box">打印裁切，自学看术语想答案、教学作教具。原创整理。</div>
<table><tr><th width="22%">术语</th><th>一句话解释</th></tr>{cards}</table>
<div class="small">合规：原创编写／无第三方素材／Noto 字体可商用／AI辅助排版已声明。</div>
"""
    made.append(build('Agent经济-术语闪卡', body, f'游戏互动品类 · 批量产出 · {TODAY}'))

    # ---- 品类3：确定性工具·x402接入检查清单（工具方法类）----
    body = f"""
<div><span class="tag">确定性工具</span><span class="tag">检查清单</span><span class="tag">{TODAY}</span></div>
<div class="box">把一个端点改造成"机器可付费"的确定性检查项。原创整理，规则明确零幻觉。</div>
<h2>接入前检查</h2>
<ol>
<li>端点是否提供确定性结果（同输入同输出、无幻觉空间）？</li>
<li>是否声明 402 支付要求（价格、币种、 facilitator）？</li>
<li>是否提供 /.well-known 发现文件与 AGENTS.md 指令？</li>
<li>是否配置 CORS（浏览器 Agent 可读）？</li>
<li>是否在 MCP Registry 注册（Agent 经济上游目录）？</li>
</ol>
<h2>接入后验证</h2>
<ul>
<li>GET 探测返回发现元数据 200</li>
<li>POST 带真实参数触发 402（空 body 的 400 是参数校验层，非收费层，勿误判）</li>
<li>付费凭证重试能否 200 交付</li>
<li>漏斗埋点是否记录 initialize→toolsList→toolCall→paidOk</li>
</ul>
<div class="tip">当前实测：MCP 目录 {mcp['mcpCatalogSize']} 服务、{mcp['relevantMcpServers']} 个相关；真钱仍 0——清单是"怎么走到付费"，不是"已付费"。</div>
<div class="small">合规：原创整理／规则为公开实践／Noto 字体可商用／AI辅助排版已声明。</div>
"""
    made.append(build('Agent经济-x402接入检查清单', body, f'确定性工具品类 · 批量产出 · {TODAY}'))

    # ---- 品类4：市场脉冲·A股关注度速览（数据服务类，合规钉死）----
    # 宁精勿滥：无真实数据时不出空壳资产，跳过并在台账标注原因
    skipped = []
    if astock.get('topGainers') and astock['total'] > 0:
        tops = ''.join(f'<tr><td>{x["name"]}</td><td>{x["code"]}</td><td>{x["changePct"]}%</td></tr>' for x in astock['topGainers'][:8])
        body = f"""
<div><span class="tag">数据服务</span><span class="tag">市场关注度</span><span class="tag">{TODAY}</span></div>
<div class="box"><b>合规声明</b>：本页为公开行情的市场关注度脉冲，仅用于判断经济侧需求信号，<b>不构成任何投资建议、不作个股推荐、不解读政策</b>。</div>
<h2>当日涨幅脉冲 TOP8（{astock['total']} 标的中）</h2>
<table><tr><th>名称</th><th>代码</th><th>涨幅</th></tr>{tops}</table>
<div class="small">用途：作为"Agent 经济能触达处的关注度信号"，指引布控方向；不是投资标的。Noto 字体可商用／AI辅助排版已声明。</div>
"""
        made.append(build('A股关注度脉冲速览', body, f'数据服务品类 · 批量产出 · {TODAY}'))
    else:
        skipped.append('A股关注度脉冲速览（源降级无真实数据，宁缺勿造空壳）')
        print('SKIP  A股关注度脉冲速览（东财源降级，无真实数据，不出空壳）')

    # ---- 落批量台账 ----
    ledger = {
        'generatedAt': datetime.datetime.now().isoformat(),
        'source': SRC,
        'date': TODAY,
        'products': [{'file': os.path.basename(p), 'bytes': os.path.getsize(p)} for p in made],
        'productCount': len(made),
        'skipped': skipped,
        'signalCount': len(hn),
        'boundary': '批量造资产≠成交；市场反馈为0的品类停更不扩产；真钱以 /stats 实测为准。',
    }
    with open(os.path.join(BASE, '批量资产台账.json'), 'w', encoding='utf-8') as f:
        json.dump(ledger, f, ensure_ascii=False, indent=2)
    print(f'BATCH_OK 批量生成 {len(made)} 个品类资产')

if __name__ == '__main__':
    main()
