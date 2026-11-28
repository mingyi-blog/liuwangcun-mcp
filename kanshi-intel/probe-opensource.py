#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
瞰势 · 开源需求雷达
通道：GitHub 网页搜索（无需 token，规避 API IP 限流）+ NPM registry
逻辑：从开源项目 star / 数量 / 描述 反推背后人的真实需求强度
输出：out/opensource-demand.json
"""
import json, re, time, urllib.parse, urllib.request, gzip, io, sys
from bs4 import BeautifulSoup

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"

# 品类关键词：学生品类为主（延续上一轮），辅以通用确定性工具
QUERIES = {
    # 学生品类
    "gpa-calculator": "GPA calculator",
    "grade-calculator": "grade calculator weighted",
    "attendance": "attendance calculator student",
    "study-planner": "study planner timetable",
    "exam-countdown": "exam countdown",
    "scholarship": "scholarship calculator",
    "research-citation": "citation generator student",
    "note-template": "study notes template",
    # 通用确定性工具（对冲）
    "invoice": "invoice generator",
    "budget": "budget calculator",
    "resume": "resume template builder",
    "converter": "unit converter calculator",
}
GITHUB = "https://github.com/search?q={q}&type=repositories"
NPM = "https://registry.npmjs.org/-/v1/search?text={q}&size=5"

def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            data = gzip.decompress(data)
        return data.decode("utf-8", "ignore")

def github_search(q):
    url = GITHUB.format(q=urllib.parse.quote(q))
    html = fetch(url)
    soup = BeautifulSoup(html, "html.parser")
    repos = []
    seen = set()
    for a in soup.select('a[href^="/"]'):
        href = a.get("href", "")
        m = re.match(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", href)
        if not m:
            continue
        full = m.group(1) + "/" + m.group(2)
        if full in seen or full.lower() in ("github", "topics"):
            continue
        # 找兄弟节点里的 star 数：从父容器向上找 aria-label="N stars"
        node = a
        stars = 0
        desc = ""
        for _ in range(6):
            node = node.parent
            if node is None:
                break
            sm = re.search(r'aria-label="([0-9,]+)\s+stars?"', str(node))
            if sm:
                stars = int(sm.group(1).replace(",", ""))
                break
        # 描述：从父容器取 p 文本
        pnode = a
        for _ in range(6):
            pnode = pnode.parent
            if pnode is None:
                break
            p = pnode.find("p")
            if p and len(p.get_text(strip=True)) > 20:
                desc = " ".join(p.get_text(" ", strip=True).split())[:180]
                break
        if stars > 0:
            seen.add(full)
            repos.append({"repo": full, "stars": stars, "desc": desc})
    repos.sort(key=lambda x: -x["stars"])
    return repos[:8]

def npm_search(q):
    url = NPM.format(q=urllib.parse.quote(q))
    try:
        data = json.loads(fetch(url))
        out = []
        for o in data.get("objects", [])[:5]:
            p = o["package"]
            out.append({
                "name": p.get("name"),
                "desc": (p.get("description") or "")[:120],
                "weekly": o.get("downloads", {}).get("weekly", 0),
            })
        return out
    except Exception as e:
        return [{"error": str(e)[:80]}]

def main():
    result = {"generated": time.strftime("%Y-%m-%d %H:%M:%S"), "channels": {}, "items": []}
    for key, q in QUERIES.items():
        rec = {"key": key, "query": q}
        try:
            rec["github"] = github_search(q)
            rec["gh_total_stars"] = sum(r["stars"] for r in rec["github"])
        except Exception as e:
            rec["github"] = []
            rec["gh_error"] = str(e)[:100]
            rec["gh_total_stars"] = 0
        time.sleep(1.2)
        try:
            rec["npm"] = npm_search(q)
            rec["npm_weekly_total"] = sum(n.get("weekly", 0) for n in rec["npm"] if isinstance(n, dict))
        except Exception as e:
            rec["npm"] = []
            rec["npm_weekly_total"] = 0
        result["items"].append(rec)
        top = rec["github"][0]["repo"] if rec["github"] else "-"
        print(f"[{key}] gh_stars={rec['gh_total_stars']:>7} repos={len(rec['github'])} npm_weekly={rec.get('npm_weekly_total',0):>6} top={top}", flush=True)
        time.sleep(1)
    result["channels"] = {"github": "web-search(no-token)", "npm": "registry+downloads"}
    out = "/workspace/kanshi-intel/out/opensource-demand.json"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print("SAVED", out)

if __name__ == "__main__":
    main()
