# -*- coding: utf-8 -*-
"""P24 一次性补丁：_collect.py 接入概念库采集（表 + 调度 + 子命令）。
所有替换 assert 唯一命中，失败即中止不写盘。
"""
import os

BASE = os.path.dirname(os.path.abspath(__file__))


def patch(path, pairs):
    p = os.path.join(BASE, path)
    src = open(p, encoding="utf-8").read()
    for old, new, tag in pairs:
        n = src.count(old)
        assert n == 1, "[FAIL] %s @ %s 匹配 %d 次（应为 1）" % (tag, path, n)
        src = src.replace(old, new, 1)
        print("[OK] %s" % tag)
    open(p, "w", encoding="utf-8", newline="").write(src)


patch("_collect.py", [
    # 1) 建表
    ("""    conn.execute(
        "CREATE TABLE IF NOT EXISTS rss_status("
        "date TEXT, source TEXT, track TEXT, track_name TEXT, ok INT, count INT, "
        "err TEXT, ms INT, PRIMARY KEY(date, source))"
    )
    return conn""",
     """    conn.execute(
        "CREATE TABLE IF NOT EXISTS rss_status("
        "date TEXT, source TEXT, track TEXT, track_name TEXT, ok INT, count INT, "
        "err TEXT, ms INT, PRIMARY KEY(date, source))"
    )
    # P24 概念库（目录=同花顺375+新浪独有；成分=新浪全量+同花顺首屏领涨；驱动事件=同花顺摘要）
    conn.execute(
        "CREATE TABLE IF NOT EXISTS concepts("
        "code TEXT PRIMARY KEY, name TEXT, src TEXT, updated TEXT, "
        "sina_label TEXT, pct REAL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS concept_drive("
        "name TEXT PRIMARY KEY, drive TEXT, cons_n INT, updated TEXT)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS concept_cons("
        "concept_code TEXT, stock_code TEXT, stock_name TEXT, src TEXT, updated TEXT, "
        "PRIMARY KEY(concept_code, stock_code))"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS concept_status("
        "date TEXT, step TEXT, ok INT, n INT, ms INT, PRIMARY KEY(date, step))"
    )
    return conn""",
     "01 get_conn 概念库 4 表"),
    # 2) 调度函数（fetch_radar 之后）
    ("""def load_trade_cal(conn):""",
     """def fetch_conceptlib(conn, date_str, full=False):
    \"\"\"P24 概念库采集：失败隔离 + 墙钟封顶，不影响盘后行情采集；非交易日也可刷新。\"\"\"
    try:
        from boardlib import conceptlib
        steps = _call_timeout(lambda: conceptlib.collect(conn, date_str, full=full), 900)
    except Exception as e:  # noqa: BLE001
        print(f"[警告] 概念库采集失败（不影响盘后数据）：{e}", flush=True)
        return
    print(f"[OK] 概念库 目录{steps.get('catalog', 0)}+新浪独有{steps.get('sina_cat', 0)} "
          f"驱动{steps.get('drive', 0)} 新浪成分{steps.get('sina', 0)} "
          f"ths领涨{steps.get('lead', 0)}(失败{steps.get('lead_fail', 0)}) "
          f"{steps.get('ms', 0) / 1000:.1f}s", flush=True)


def load_trade_cal(conn):""",
     "02 fetch_conceptlib 调度"),
    # 3) 子命令
    ("""    ap.add_argument("--rss-only", action="store_true", help="只刷新资讯雷达消息面（非交易日也可用）")""",
     """    ap.add_argument("--rss-only", action="store_true", help="只刷新资讯雷达消息面（非交易日也可用）")
    ap.add_argument("--concept-only", action="store_true", help="只刷新概念库（非交易日也可用）")
    ap.add_argument("--cons-full", action="store_true", help="概念库冷启动：同花顺首屏领涨全量抓（约 4 分钟）")""",
     "03 args"),
    ("""    conn = get_conn()
    if args.rss_only:
        fetch_radar(conn, date_str, now)
        conn.close()
        return""",
     """    conn = get_conn()
    if args.rss_only:
        fetch_radar(conn, date_str, now)
        conn.close()
        return
    if args.concept_only:
        fetch_conceptlib(conn, date_str, full=args.cons_full)
        conn.close()
        return""",
     "04 --concept-only 分支"),
    # 4) 盘后主流程接入（消息面之后、交易日历判断之前——周末概念目录与消息面同样值得刷）
    ("""    # P19 消息面：放在交易日历判断之前，周末也照常刷新（对周一开盘最关键）
    fetch_radar(conn, date_str, now)
    cal = load_trade_cal(conn)""",
     """    # P19 消息面 + P24 概念库：放在交易日历判断之前，周末也照常刷新（对周一开盘最关键）
    fetch_radar(conn, date_str, now)
    fetch_conceptlib(conn, date_str, full=args.cons_full)
    cal = load_trade_cal(conn)""",
     "05 盘后主流程接入"),
])
print("[DONE] P24 collect patch applied")
