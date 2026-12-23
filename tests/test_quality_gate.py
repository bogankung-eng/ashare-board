# -*- coding: utf-8 -*-
"""数据质量门禁与自动补采测试（12-18 生产事故复现）"""
import json
import os
import sqlite3
import sys
import tempfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from boardlib.quality import (  # noqa: E402
    ensure_tables,
    evaluate_day,
    inject_banner,
    mark_collect_status,
    record_pool_result,
    repair_and_gate,
)
from boardlib.analysis import _hhmm_to_min, analyze_day_timeline  # noqa: E402
import boardlib.analysis as A  # noqa: E402

D = "20261218"


@pytest.fixture
def conn():
    c = sqlite3.connect(":memory:")
    c.execute("CREATE TABLE pool_daily(date TEXT, pool_type TEXT, code TEXT, name TEXT, data_json TEXT, collected_at TEXT, PRIMARY KEY(date,pool_type,code))")
    c.execute("CREATE TABLE breadth(date TEXT, up INT, down INT, flat INT, limit_up INT, limit_down INT, total INT, activity TEXT, data_json TEXT, collected_at TEXT)")
    c.execute("CREATE TABLE collect_log(date TEXT, status TEXT, collected_at TEXT, PRIMARY KEY(date))")
    ensure_tables(c)
    yield c
    c.close()


def seed_pool(c, kind, n, t="093000"):
    rows = [("600%03d" % i, f"股票{i}", {"代码": "600%03d" % i, "名称": f"股票{i}", "首次封板时间": t, "所属行业": "电子"}) for i in range(n)]
    record_pool_result(c, D, kind, rows, "2026-12-18 15:30:00")


def seed_breadth(c, up, limit_up):
    c.execute("INSERT OR REPLACE INTO breadth(date,up,down,flat,limit_up,limit_down,total,activity,data_json,collected_at) VALUES (?,?,0,0,?,0,5000,'','{}','now')", (D, up, limit_up))
    c.commit()


def test_1218_repro_missing_zt_blocks_publish(conn):
    """复现 12-18：zt 采集失败(None)、zb 有 31 只 → 必须判 blocked 且绝不算出'可发布'。"""
    record_pool_result(conn, D, "zt", None, "now", "read timeout")
    seed_pool(conn, "zb", 31)
    mark_collect_status(conn, D, "ok", "now")  # 旧代码错误地写 ok
    seed_breadth(conn, up=4389, limit_up=50)
    v = evaluate_day(conn, D)
    assert v["level"] == "blocked"
    assert "zt" in v["missing_kinds"]
    assert any("zbrate_100" in x or "zt_vs_breadth" in x for x in v["all_issues"])


def test_empty_dt_is_legal_not_failure(conn):
    """合法零跌停（rows=[]）不能误判为采集失败。"""
    seed_pool(conn, "zt", 40)
    record_pool_result(conn, D, "dt", [], "now")
    record_pool_result(conn, D, "zb", [], "now")
    seed_breadth(conn, up=3000, limit_up=40)
    mark_collect_status(conn, D, "ok", "now")
    v = evaluate_day(conn, D)
    assert v["level"] == "ok"
    assert v["missing_kinds"] == []


def test_zt_missing_but_dt_zb_present_not_in_load_dates(conn, monkeypatch):
    """缺 zt 但写 partial 后，load_dates 不再选中该脏日期。"""
    record_pool_result(conn, D, "zt", None, "now")
    seed_pool(conn, "zb", 10)
    mark_collect_status(conn, D, "partial", "now")
    assert D not in A.load_dates(conn)


def test_auto_repair_success_round1(conn):
    """首次缺 zt，自动定向补采第一轮拿到 50 只涨停 → 修复为 ok。"""
    record_pool_result(conn, D, "zt", None, "now", "timeout")
    seed_pool(conn, "zb", 5)
    seed_breadth(conn, up=3000, limit_up=50)

    def fake_fetch(kind, date_str):
        assert kind == "zt"
        return ([(f"60{i:04d}", f"股票{i}", {"代码": f"60{i:04d}", "名称": f"股票{i}"}) for i in range(50)], 50)

    v = repair_and_gate(conn, D, fake_fetch, max_rounds=2, now="now")
    assert v["level"] == "ok"
    assert v["zt"] == 50
    st = conn.execute("SELECT status FROM collect_log WHERE date=?", (D,)).fetchone()[0]
    assert st == "ok"


def test_auto_repair_still_fails_after_2_rounds_blocks(conn):
    """补采 2 轮全失败 → 最终仍 blocked，且历史误标 'ok' 被降级为 'partial' 防污染。"""
    record_pool_result(conn, D, "zt", None, "now")
    seed_pool(conn, "zb", 5)
    seed_breadth(conn, up=3000, limit_up=50)
    mark_collect_status(conn, D, "ok", "now")
    calls = []

    def bad_fetch(kind, date_str):
        calls.append(kind)
        return None, 0

    v = repair_and_gate(conn, D, bad_fetch, max_rounds=2, now="now")
    assert v["level"] == "blocked"
    assert calls == ["zt", "zt"]  # 只补失败池，不重跑全量
    st = conn.execute("SELECT status FROM collect_log WHERE date=?", (D,)).fetchone()[0]
    assert st == "partial"


def test_zb_missing_blocks_fake_zero_zbrate(conn):
    """炸板池接口失败（不是合法 0 炸板）会假造 0% 炸板率 → 必须阻断并补采。"""
    seed_pool(conn, "zt", 60)
    record_pool_result(conn, D, "zb", None, "now", "timeout")
    mark_collect_status(conn, D, "partial", "now")
    v = evaluate_day(conn, D)
    assert v["level"] == "blocked"
    assert "zb" in v["missing_kinds"]


def test_dt_missing_is_degraded_with_banner(conn):
    """仅跌停池接口失败 → degraded 可发布但强制挂横幅提示。"""
    seed_pool(conn, "zt", 60)
    seed_pool(conn, "zb", 10)
    record_pool_result(conn, D, "dt", None, "now", "dt timeout")
    mark_collect_status(conn, D, "partial", "now")
    v = evaluate_day(conn, D)
    assert v["level"] == "degraded"
    html = inject_banner("<html><body><div>ok</div></body></html>", v)
    assert 'id="quality-gate-banner"' in html
    assert "dt" in html


def test_ok_verdict_has_zero_banner(conn):
    """ok 状态下产物零改动（不注入横幅，保证 P26 等价性测试兼容）。"""
    v = {"level": "ok"}
    assert inject_banner("<html><body>x</body></html>", v) == "<html><body>x</body></html>"


def test_no_data_day_returns_no_data(conn):
    assert evaluate_day(conn, "20261219")["level"] == "no_data"


@pytest.mark.parametrize("raw,expected", [
    ("000000", 570),   # 竞价一字特殊值
    ("092500", 565),   # 正常 09:25
    ("09:35:10", 575), # 兼容带冒号格式
    ("100000", 600),
    (None, 900),       # 缺省 15:00
    ("999999", 900),   # 超范围回退
])
def test_hhmm_to_min_boundaries(raw, expected):
    assert _hhmm_to_min(raw) == expected


def test_timeline_no_out_of_session_points():
    days = {"20261222": {"pools": {
        "zt": [{"代码": "1", "名称": "一字", "首次封板时间": "000000", "连板数": 1},
               {"代码": "2", "名称": "正常", "首次封板时间": "101500", "连板数": 2}],
        "zb": [],
        "dt": [],
    }}}
    tl = analyze_day_timeline(days, ["20261222"])
    assert all(540 <= e["t"] <= 930 for e in tl["events"])
    assert tl["n_up"] + tl["n_zb"] == len(tl["events"]) == 2
