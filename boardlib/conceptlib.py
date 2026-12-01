# -*- coding: utf-8 -*-
"""P24 A股概念库：概念目录 + 成分股 + 驱动事件 + 领涨股。

数据源（2026-12-01 逐一实测，全部绕开被代理拒绝的 push2.eastmoney.com）：
- 同花顺概念目录 375 个（stock_board_concept_name_ths）：目录真值，
  含华为昇腾 / 华为鲲鹏 / 算力租赁 / 液冷服务器 / CPO 等新概念
- 同花顺概念摘要（stock_board_concept_summary_ths）：驱动事件 + 成分股数量
- 同花顺概念详情页首屏领涨 20 只（q.10jqka.com.cn/gn/detail/code/{code}，免 cookie）：
  ajax 分页被 hexin-v/403 反爬死锁，但首屏领涨正是「概念热起来时看谁在动」的精华
- 新浪概念 172 个（stock_sector_spot(indicator="概念")）+ Market_Center.getHQNodeData
  JSON 直抓全量成分股（含当日涨跌幅）；目录较旧（无昇腾/算力），与同花顺目录合并、不强行桥接
- 涨停反查：生成层用 zt_reasons.reason 关键词匹配概念名自动并入成员（P20 属性簇同款真值思路）

失败隔离：单请求 try + 12s 超时，请求间 sleep 降反爬；任一源失败不拖垮整轮。
只在 _collect.py 进程内 import（依赖 akshare，须用 D:\\Python312 运行）。
"""
import json
import random
import re
import string
import time
import urllib.request

DEFAULT_LEAD_SLEEP = 0.35
DEFAULT_SINA_SLEEP = 0.22
SINA_PAGE = 100
SINA_MAX_PAGES = 8
REQ_TIMEOUT = 12
LEAD_PARSE_CAP = 24


def _norm(name):
    """概念名归一：去括号内容与常见后缀，供搜索与反查关键词。"""
    n = re.sub(r"\(.*?\)|（.*?）|概念股|概念|板块", "", str(name or "")).strip()
    return n


# ---------------------------------------------------------------- 同花顺
def load_ths_catalog():
    import akshare as ak
    import warnings
    warnings.filterwarnings("ignore")
    df = ak.stock_board_concept_name_ths()
    return [(str(r["code"]).zfill(6), str(r["name"]).strip()) for _, r in df.iterrows()]


def load_ths_summary():
    import akshare as ak
    import warnings
    warnings.filterwarnings("ignore")
    df = ak.stock_board_concept_summary_ths()
    out = {}
    for _, r in df.iterrows():
        out[str(r["概念名称"]).strip()] = {
            "drive": str(r.get("驱动事件") or "")[:160],
            "cons_n": int(r.get("成分股数量") or 0),
        }
    return out


_THS_UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120 Safari/537.36",
    "Referer": "http://q.10jqka.com.cn/",
}


def _ths_html(url):
    req = urllib.request.Request(url, headers=_THS_UA)
    return urllib.request.urlopen(req, timeout=REQ_TIMEOUT).read().decode("gbk", "ignore")


def fetch_ths_lead(ths_code):
    """同花顺概念详情页首屏领涨成员（免 cookie 可达）。返回 [(code6, name)]。"""
    html = _ths_html(f"http://q.10jqka.com.cn/gn/detail/code/{ths_code}/")
    raw = re.findall(r'stockpage\.10jqka\.com\.cn/(\d{6})/?"[^>]*>\s*([^<]{1,14})\s*<', html)
    names = {}
    for code, text in raw:
        text = text.strip()
        if not code.isdigit() or not text or text.isdigit():
            continue
        names.setdefault(code, text)
    return [(c, n) for c, n in list(names.items())[:LEAD_PARSE_CAP]]


# ---------------------------------------------------------------- 新浪
def load_sina_concepts():
    import akshare as ak
    import warnings
    warnings.filterwarnings("ignore")
    df = ak.stock_sector_spot(indicator="概念")
    out = []
    for _, r in df.iterrows():
        try:
            pct = round(float(r.get("涨跌幅") or 0), 2)
        except (TypeError, ValueError):
            pct = 0.0
        out.append((str(r["label"]).strip(), str(r["板块"]).strip(), pct))
    return out


_SINA_UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    "Referer": "http://finance.sina.com.cn/",
}


def _sina_get(url):
    req = urllib.request.Request(url, headers=_SINA_UA)
    return urllib.request.urlopen(req, timeout=REQ_TIMEOUT).read().decode("utf-8", "ignore")


def fetch_sina_cons(label):
    """新浪概念全量成分股（JSON 直抓，自动翻页）。返回 [(code6, name, pct)]。"""
    out = []
    pages = SINA_MAX_PAGES
    for page in range(1, pages + 1):
        url = ("http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/"
               f"Market_Center.getHQNodeData?page={page}&num={SINA_PAGE}&sort=changepercent"
               f"&asc=0&node={label}&symbol=&_s_r_a=page")
        raw = _sina_get(url).strip()
        if not raw or raw == "null":
            break
        rows = json.loads(raw)
        if not rows:
            break
        for r in rows:
            sym = str(r.get("code") or r.get("symbol") or "")
            code = sym[-6:]
            if code.isdigit():
                try:
                    pct = round(float(r.get("changepercent") or 0), 2)
                except (TypeError, ValueError):
                    pct = 0.0
                out.append((code, str(r.get("name") or "").strip(), pct))
        if len(rows) < SINA_PAGE:
            break
        time.sleep(DEFAULT_SINA_SLEEP)
    # 去重保序
    seen = set()
    uniq = []
    for c, n, _p in out:
        if c not in seen:
            seen.add(c)
            uniq.append((c, n, _p))
    return uniq


# ---------------------------------------------------------------- 主入口
def collect(conn, date_str, full=False, lead_limit=80,
            lead_sleep=DEFAULT_LEAD_SLEEP, sina_sleep=DEFAULT_SINA_SLEEP):
    # 兼容旧表结构：concept_cons 补 pct 快照列（新浪采集时刻的当日涨幅）
    cols = [r[1] for r in conn.execute("PRAGMA table_info(concept_cons)")]
    if cols and "pct" not in cols:
        conn.execute("ALTER TABLE concept_cons ADD COLUMN pct REAL")
        conn.commit()
    """概念库采集主入口（失败隔离，逐步落库）。

    full=True：同花顺首屏领涨全量抓（冷启动，约 4 分钟）。
    full=False：每日增量——首屏领涨只刷「updated 最旧的前 lead_limit 个」。
    返回 {catalog, drive, sina, lead, ms} 各步骤计数。
    """
    t0 = time.time()
    steps = {"catalog": 0, "drive": 0, "sina": 0, "lead": 0, "lead_fail": 0}
    now = date_str

    # 1) 同花顺概念目录
    try:
        cat = load_ths_catalog()
        conn.executemany(
            "INSERT OR REPLACE INTO concepts(code,name,src,updated) VALUES (?,?, 'ths', ?)",
            [(c, n, now) for c, n in cat])
        conn.commit()
        steps["catalog"] = len(cat)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 同花顺概念目录失败：{e}", flush=True)

    # 2) 新浪概念目录（独有者并入，同名者标记 dual）
    sina_map = {}
    try:
        sina = load_sina_concepts()
        ths_names = {n: c for c, n in conn.execute("SELECT code,name FROM concepts WHERE src='ths'")}
        for label, name, pct in sina:
            src = "dual" if name in ths_names else "sina"
            code = ths_names.get(name, "sina_" + label)
            sina_map[label] = (code, name, pct, src)
            conn.execute(
                "INSERT OR REPLACE INTO concepts(code,name,src,updated,sina_label,pct)"
                " VALUES (?,?,?,?,?,?)", (code, name, src, now, label, pct))
        conn.commit()
        steps["sina_cat"] = len(sina)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 新浪概念目录失败：{e}", flush=True)

    # 3) 驱动事件
    try:
        sm = load_ths_summary()
        conn.executemany(
            "INSERT OR REPLACE INTO concept_drive(name,drive,cons_n,updated) VALUES (?,?,?,?)",
            [(n, v["drive"], v["cons_n"], now) for n, v in sm.items()])
        conn.commit()
        steps["drive"] = len(sm)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 同花顺概念摘要失败：{e}", flush=True)

    # 4) 新浪成分股全量
    try:
        rows = []
        for label, (code, name, pct, src) in sina_map.items():
            try:
                cons = fetch_sina_cons(label)
                rows.extend((code, c, n, "sina", now, p) for c, n, p in cons)
                time.sleep(sina_sleep)
            except Exception as e:  # noqa: BLE001
                print(f"[警告] 新浪成分 {name} 失败：{e}", flush=True)
        conn.executemany(
            "INSERT OR REPLACE INTO concept_cons(concept_code,stock_code,stock_name,src,updated,pct)"
            " VALUES (?,?,?,?,?,?)", rows)
        conn.commit()
        steps["sina"] = len(rows)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 新浪成分股入库失败：{e}", flush=True)

    # 5) 同花顺首屏领涨（full=全量；否则最久未更新优先）
    try:
        targets = [(c, n) for c, n in conn.execute(
            "SELECT code,name FROM concepts WHERE src IN ('ths','dual') ORDER BY RANDOM()")]
        if not full:
            have = {c: u for c, u in conn.execute(
                "SELECT concept_code, MAX(updated) FROM concept_cons WHERE src='ths_lead' GROUP BY concept_code")}
            targets.sort(key=lambda x: (have.get(x[0], ""), random.random()))
            targets = targets[:lead_limit]
        rows = []
        for code, name in targets:
            try:
                cons = fetch_ths_lead(code)
                rows.extend((code, c, n, "ths_lead", now) for c, n in cons)
                time.sleep(lead_sleep)
            except Exception as e:  # noqa: BLE001
                steps["lead_fail"] += 1
                if steps["lead_fail"] <= 3:
                    print(f"[警告] ths 领涨 {name} 失败：{e}", flush=True)
        conn.executemany(
            "INSERT OR REPLACE INTO concept_cons(concept_code,stock_code,stock_name,src,updated)"
            " VALUES (?,?,?,?,?)", rows)
        conn.commit()
        steps["lead"] = len(rows)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 同花顺首屏领涨失败：{e}", flush=True)

    steps["ms"] = int((time.time() - t0) * 1000)
    conn.execute(
        "INSERT OR REPLACE INTO concept_status(date,step,ok,n,ms) VALUES (?,?,?,?,?)",
        (date_str, "collect", 1, sum(steps[k] for k in ("catalog", "drive", "sina", "lead")),
         steps["ms"]))
    conn.commit()
    return steps


def random_qgqp():
    return "".join(random.choices(string.digits, k=32))
