# -*- coding: utf-8 -*-
"""
数据质量门禁与自动补采（P27，零网络依赖，fetch_fn 可注入测试）

根因背景（2026-12-18 生产事故复盘）：
- 涨停池超时失败返回 None，_collect 却无条件写 collect_log status='ok'；
  load_dates 只取 status='ok' → 该日被当成有效交易日；
  同时 dt/zb 有数据而 zt=0 → 炸板率 = zb/(zt+zb) = 100%，看板与简报照发，且下次重跑被 'ok' 跳过锁死。
- 本模块负责：
  1) 区分「接口失败」与「合法空表」（pool_fetch_log），collect_log 只给核心池健康日写 'ok'；
  2) 发布前交叉验证不变量（涨停池 vs 广度涨停数 vs 炸板池），缺失自动定向补采；
  3) 无法修复的阻断级异常拒绝发布，保护线上最后一份好数据。
"""
import datetime as _dt
import json
import sqlite3

CORE_BLOCK_KINDS = ("zt", "zb")  # zt 缺失会造假炸板率；zb 缺失会假造 0% 炸板率 → 都阻断
SOFT_KINDS = ("dt",)            # dt 允许业务上为 0，但接口失败会低估退潮风险 → 降级提示


def ensure_tables(conn):
    conn.execute(
        "CREATE TABLE IF NOT EXISTS pool_fetch_log("
        "date TEXT, kind TEXT, ok INT, n INT, err TEXT, updated_at TEXT, "
        "PRIMARY KEY(date, kind))"
    )
    conn.commit()


def record_pool_result(conn, date_str, kind, rows, now, err=""):
    """记录一次池采集结果并落库 pool_daily（成功才写 pool_daily；区分 None 失败与 [] 合法空表）。"""
    ensure_tables(conn)
    if rows is None:
        conn.execute(
            "INSERT OR REPLACE INTO pool_fetch_log(date,kind,ok,n,err,updated_at) VALUES (?,?,?,?,?,?)",
            (date_str, kind, 0, 0, (err or "fetch failed")[:200], now),
        )
        conn.commit()
        return False, 0

    if rows:
        conn.executemany(
            "INSERT OR REPLACE INTO pool_daily(date, pool_type, code, name, data_json, collected_at)"
            " VALUES (?,?,?,?,?,?)",
            [
                (date_str, kind, code, name, json.dumps(item, ensure_ascii=False), now)
                for code, name, item in rows
            ],
        )
    n = len(rows)
    conn.execute(
        "INSERT OR REPLACE INTO pool_fetch_log(date,kind,ok,n,err,updated_at) VALUES (?,?,?,?,?,?)",
        (date_str, kind, 1, n, "", now),
    )
    conn.commit()
    return True, n


def _pool_count(conn, date_str, kind):
    r = conn.execute(
        "SELECT COUNT(*) FROM pool_daily WHERE date=? AND pool_type=?", (date_str, kind)
    ).fetchone()
    return int(r[0]) if r else 0


def _fetch_status(conn, date_str, kind):
    ensure_tables(conn)
    r = conn.execute(
        "SELECT ok, err FROM pool_fetch_log WHERE date=? AND kind=?", (date_str, kind)
    ).fetchone()
    return (int(r[0]), r[1] or "") if r else (None, "")


def evaluate_day(conn, date_str):
    """评估某日数据是否达到发布标准。

    返回：{ date, level: ok|degraded|blocked|no_data, zt, dt, zb, breadth_up, breadth_lu,
            missing_kinds, issues, log_status }
    - missing_kinds：接口失败需定向补采的池种类
    - blocked：核心池（zt/zb）缺失或三方物理矛盾，绝不可发布
    - degraded：辅助数据缺失（dt 或广度），可发布但须显著标注
    """
    ensure_tables(conn)
    log_row = conn.execute(
        "SELECT status FROM collect_log WHERE date=?", (date_str,)
    ).fetchone()
    log_status = log_row[0] if log_row else None

    zt = _pool_count(conn, date_str, "zt")
    dt = _pool_count(conn, date_str, "dt")
    zb = _pool_count(conn, date_str, "zb")

    b = conn.execute(
        "SELECT up, limit_up FROM breadth WHERE date=?", (date_str,)
    ).fetchone()
    b_up = int(b[0]) if b and b[0] is not None else None
    b_lu = int(b[1]) if b and b[1] is not None else None

    # 非交易日 / 尚未有任何采集记录
    if log_status is None and zt == 0 and dt == 0 and zb == 0:
        return {
            "date": date_str, "level": "no_data", "zt": zt, "dt": dt, "zb": zb,
            "breadth_up": b_up, "breadth_lu": b_lu,
            "missing_kinds": [], "issues": [], "log_status": log_status,
        }

    missing_kinds = []
    issues = []          # 阻断级问题
    warns = []           # 降级级提示

    for kind in ("zt", "zb", "dt"):
        ok_flag, err = _fetch_status(conn, date_str, kind)
        if ok_flag == 0:
            missing_kinds.append(kind)
            msg = f"{kind} 池接口采集失败（{err[:60] or 'fetch failed'}，库内 {('zt' if kind=='zt' else 'dt' if kind=='dt' else 'zb')}={ {'zt':zt,'dt':dt,'zb':zb}[kind] }）"
            if kind in CORE_BLOCK_KINDS:
                issues.append(f"{kind}_fetch_failed: {msg}")
            else:
                warns.append(f"{kind}_fetch_failed: {msg}")

    # 交叉物理不变量（防止 fetch_log 缺失的历史脏数据或 status='ok' 误标）
    if zt == 0 and b_lu is not None and b_lu > 0:
        issues.append(f"zt_vs_breadth: 涨停池 0 只但市场广度涨停 {b_lu} 只，池子缺失")
        if "zt" not in missing_kinds:
            missing_kinds.append("zt")
    if zt == 0 and b_up is not None and b_up > 300:
        issues.append(f"zt_vs_up: 涨停池 0 只但全市场上涨 {b_up} 家，明显违背盘面常识")
        if "zt" not in missing_kinds:
            missing_kinds.append("zt")
    if zt == 0 and zb > 0:
        issues.append(f"zbrate_100_contradiction: 涨停 0 而炸板 {zb}（炸板率被算成 100%）")
        if "zt" not in missing_kinds:
            missing_kinds.append("zt")

    # 历史旧 'ok' 标记修正建议（由调用方决定落库）
    if b is None or b_up is None:
        warns.append("breadth_missing: 市场广度数据缺失")

    level = "ok"
    if issues:
        level = "blocked"
    elif warns or log_status != "ok":
        level = "degraded"

    return {
        "date": date_str, "level": level, "zt": zt, "dt": dt, "zb": zb,
        "breadth_up": b_up, "breadth_lu": b_lu,
        "missing_kinds": missing_kinds, "issues": issues + (warns if level == "degraded" else []),
        "all_issues": issues, "warns": warns, "log_status": log_status,
    }


def mark_collect_status(conn, date_str, status, now):
    conn.execute(
        "INSERT OR REPLACE INTO collect_log(date, status, collected_at) VALUES (?,?,?)",
        (date_str, status, now),
    )
    conn.commit()


def repair_and_gate(conn, date_str, fetch_fn, max_rounds=2, now=None):
    """自动定向补采自愈：只补缺失的池种类（不跑全量概念库），最多 max_rounds 轮。

    fetch_fn(kind, date_str) -> (rows, n)，与 _collect.fetch_pool 签名一致（可注入 mock）。
    """
    now = now or _dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    ensure_tables(conn)
    v = evaluate_day(conn, date_str)
    for _ in range(max_rounds):
        need = list(v.get("missing_kinds") or [])
        # 核心池为 0 但 fetch_log 未记录失败也纳入补采
        if v["zt"] == 0 and "zt" not in need:
            need.append("zt")
        if not need and v["level"] != "blocked":
            break
        for kind in need:
            try:
                rows, _n = fetch_fn(kind, date_str)
            except Exception as e:  # noqa: BLE001
                rows = None
                err = f"{type(e).__name__}: {e}"
                record_pool_result(conn, date_str, kind, None, now, err)
                continue
            err = "" if rows is not None else "returned None"
            record_pool_result(conn, date_str, kind, rows, now, err)
        v = evaluate_day(conn, date_str)

    # 门禁状态回写 collect_log：健康达标主动回写 'ok'（避免补采成功后卡在 partial/degraded），
    # 仍阻断但曾被误标 'ok' 的降级为 'partial' 防止污染看板 load_dates。
    if not v.get("missing_kinds") and not v.get("all_issues") and v["zt"] > 0:
        mark_collect_status(conn, date_str, "ok", now)
        v = evaluate_day(conn, date_str)
    elif v["level"] == "blocked" and v["log_status"] == "ok":
        mark_collect_status(conn, date_str, "partial", now)
    return v


def quality_banner_html(verdict):
    """degraded 时注入看板顶部的质量提示横幅（ok 时不注入任何内容，保持产物零差异）。"""
    if verdict.get("level") != "degraded":
        return ""
    txt = "；".join(verdict.get("warns") or verdict.get("issues") or ["部分数据缺失"])
    return (
        '<div id="quality-gate-banner" style="position:relative;z-index:9999;'
        'background:#FAEEDA;color:#633806;border-bottom:1px solid #EF9F27;'
        'padding:8px 16px;font-size:13px;line-height:1.5;text-align:center;">'
        f"⚠️ 数据完整性提示：{txt}</div>"
    )


def inject_banner(html, verdict):
    banner = quality_banner_html(verdict)
    if not banner:
        return html
    if '<div id="quality-gate-banner"' in html:
        return html
    idx = html.lower().find("<body")
    if idx >= 0:
        end = html.find(">", idx)
        if end >= 0:
            return html[: end + 1] + banner + html[end + 1:]
    return banner + html
