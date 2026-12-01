# -*- coding: utf-8 -*-
"""P24 生成层补丁：analysis.py 概念库装配 + _gen_board.py 拆写 concepts.json。"""
import os

BASE = os.path.dirname(os.path.abspath(__file__))


def patch(path, pairs):
    p = os.path.join(BASE, path)
    src = open(p, encoding="utf-8").read()
    for old, new, tag in pairs:
        n = src.count(old)
        assert n == 1, "[FAIL] %s @ %s 匹配 %d 次（应为 1）" % (tag, path, n)
        src = src.replace(old, new, 1)
        print("[OK] %s @ %s" % (tag, path))
    open(p, "w", encoding="utf-8", newline="").write(src)


LOAD_FN = '''
def _norm_concept(name):
    """概念名归一：去括号内容与常见后缀，供涨停原因反查与搜索。"""
    import re as _re
    return _re.sub(r"\\(.*?\\)|（.*?）|概念股|概念|板块", "", str(name or "")).strip()


def load_conceptlib(conn, days, dates):
    """P24 概念库：目录摘要（payload）+ 成员明细（concepts.json 懒加载）。

    热度 = 本地口径：概念成员里今日涨停数 / 涨幅≥5% 数 / 平均涨幅（kline 覆盖内），
    成分股来源 src：sina 全量 / ths_lead 首屏领涨 / zt 涨停原因反查（自动积累）。
    """
    empty = {"updated": "", "index": [], "hot": []}
    if not dates:
        return empty, {}
    today = dates[-1]
    iso = today[:4] + "-" + today[4:6] + "-" + today[6:8]
    day = days.get(today) or {}
    zt_rows = (day.get("pools") or {}).get("zt", [])
    zt_set = {str(r.get("代码")) for r in zt_rows}
    zt_names = {str(r.get("代码")): str(r.get("名称") or "") for r in zt_rows}
    lb_map = {str(r.get("代码")): int(r.get("连板数") or 1) for r in zt_rows}
    pct_map = {}
    for code, p in conn.execute("SELECT code,pct FROM kline WHERE date=?", (iso,)):
        if p is not None:
            pct_map[str(code)] = round(float(p), 2)
    drive = {n: (str(d or ""), int(cn or 0)) for n, d, cn in
             conn.execute("SELECT name,drive,cons_n FROM concept_drive")}
    cats = conn.execute("SELECT code,name,src,updated FROM concepts").fetchall()
    cons = {}
    for cc, sc, sn, src in conn.execute(
            "SELECT concept_code,stock_code,stock_name,src FROM concept_cons"):
        cons.setdefault(cc, {})[sc] = (sn, src)
    reasons = [(str(c), str(r)) for c, r in conn.execute(
        "SELECT code,reason FROM zt_reasons WHERE date=?", (today,))]

    index = []
    detail = {}
    for code, name, src, upd in cats:
        mem = dict(cons.get(code) or {})
        kw = _norm_concept(name)
        if len(kw) >= 2:
            for zcode, zreason in reasons:
                if kw in zreason and zcode not in mem:
                    mem[zcode] = ("", "zt")
        rows = []
        zt_n = up5 = 0
        pcts = []
        for sc, (sn, sr) in mem.items():
            p = pct_map.get(sc)
            is_zt = 1 if sc in zt_set else 0
            if is_zt:
                zt_n += 1
            if p is not None:
                pcts.append(p)
                if p >= 5:
                    up5 += 1
            rows.append([sc, sn or zt_names.get(sc, ""), p if p is not None else 0.0,
                         is_zt, lb_map.get(sc, 0) if is_zt else 0, sr])
        rows.sort(key=lambda r: (-r[3], -(r[2] or 0), r[0]))
        avg = round(sum(pcts) / len(pcts), 2) if pcts else 0.0
        d = drive.get(name) or drive.get(kw) or ("", 0)
        index.append([code, name, len(rows), zt_n, up5, avg, src,
                      (d[0][:60] if d[0] else ""), d[1]])
        if rows:
            detail[code] = rows

    index.sort(key=lambda r: (-r[3], -r[4], -r[5], r[1]))
    hot = []
    for code, name, n_cons, zt_n, up5, avg, src, drv, dcons_n in index[:40]:
        if zt_n <= 0 and up5 <= 0:
            break
        leaders = []
        for r in detail.get(code, [])[:8]:
            if r[3] or (r[2] or 0) >= 5:
                leaders.append({"c": r[0], "n": r[1], "p": r[2], "zt": r[3], "lb": r[4]})
            if len(leaders) >= 5:
                break
        hot.append({"code": code, "name": name, "cons_n": n_cons, "zt_n": zt_n,
                    "up5": up5, "avg": avg, "drive": drv, "leaders": leaders})
    return {"updated": today, "index": index, "hot": hot}, detail
'''

patch("boardlib/analysis.py", [
    ("from . import patterns as patterns_mod  # P23 K线技术形态识别",
     "from . import patterns as patterns_mod  # P23 K线技术形态识别\n# P24 概念库：生成层零 akshare 依赖（采集层 conceptlib 只在 _collect 进程 import）",
     "01 import 注记"),
    ("def build(dates):", LOAD_FN + "\ndef build(dates):", "02 load_conceptlib"),
    ("""    patterns = patterns_mod.detect(conn, dates)
    conn.close()""",
     """    patterns = patterns_mod.detect(conn, dates)
    # P24 概念库：index 进 payload，成员明细由 _gen_board 拆写 concepts.json（懒加载）
    conceptlib, concept_detail = load_conceptlib(conn, days, dates)
    conn.close()""",
     "03 build 调用"),
    ('            "anchor": anchor, "patterns": patterns}',
     '            "anchor": anchor, "patterns": patterns, "conceptlib": conceptlib}',
     "04 payload"),
])

patch("_gen_board.py", [
    ('html = TEMPLATE.replace("__DATA__", json.dumps(data, ensure_ascii=False))',
     '''# P24 概念库：成员明细拆写 concepts.json（前端懒加载），payload 只留 index/hot
concept_detail = (data.get("conceptlib") or {}).pop("detail", {})
concept_json = json.dumps({"updated": (data.get("conceptlib") or {}).get("updated", ""),
                           "map": concept_detail}, ensure_ascii=False, separators=(",", ":"))
for out_dir in {os.path.dirname(OUT), os.path.join(BASE, "public")}:
    try:
        with open(os.path.join(out_dir, "concepts.json"), "w", encoding="utf-8") as f:
            f.write(concept_json)
    except OSError as e:
        print(f"[警告] concepts.json 写入失败 {out_dir}: {e}")
html = TEMPLATE.replace("__DATA__", json.dumps(data, ensure_ascii=False))''',
     "05 拆写 concepts.json"),
])
print("[DONE] P24 gen patch applied")
