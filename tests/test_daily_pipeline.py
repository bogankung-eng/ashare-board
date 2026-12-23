# -*- coding: utf-8 -*-
"""_daily 门禁与双通道推送流程单元测试（全部 mock/临时文件，不触网不改线上）"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import _daily  # noqa: E402
from boardlib.quality import record_pool_result, mark_collect_status, ensure_tables  # noqa: E402
import sqlite3  # noqa: E402


def make_temp_db(tmp_path):
    db = tmp_path / "t.db"
    c = sqlite3.connect(str(db))
    c.execute("CREATE TABLE pool_daily(date TEXT, pool_type TEXT, code TEXT, name TEXT, data_json TEXT, collected_at TEXT, PRIMARY KEY(date,pool_type,code))")
    c.execute("CREATE TABLE breadth(date TEXT, up INT, down INT, flat INT, limit_up INT, limit_down INT, total INT, activity TEXT, data_json TEXT, collected_at TEXT)")
    c.execute("CREATE TABLE collect_log(date TEXT, status TEXT, collected_at TEXT, PRIMARY KEY(date))")
    ensure_tables(c)
    c.commit()
    c.close()
    return str(db)


def _fill(db, d, zt_n, zb_n=5):
    c = sqlite3.connect(db)
    for kind, n in (("zt", zt_n), ("zb", zb_n), ("dt", 2)):
        if n:
            rows = [(f"{i:06d}", f"s{i}", {"代码": f"{i:06d}"}) for i in range(n)]
            record_pool_result(c, d, kind, rows, "now")
        else:
            record_pool_result(c, d, kind, [], "now")
    c.execute("INSERT OR REPLACE INTO breadth(date,up,down,flat,limit_up,limit_down,total,activity,data_json,collected_at) VALUES (?,3000,500,10,50,3,5000,'','{}','now')", (d,))
    c.commit()
    c.close()


def test_pipeline_auto_repair_then_ok(tmp_path):
    db = make_temp_db(tmp_path)
    d = "20261223"
    c = sqlite3.connect(db)
    record_pool_result(c, d, "zt", None, "now", "timeout")
    record_pool_result(c, d, "zb", [(str(i), "x", {}) for i in range(5)], "now")
    c.execute("INSERT OR REPLACE INTO breadth(date,up,down,flat,limit_up,limit_down,total,activity,data_json,collected_at) VALUES (?,3000,500,10,50,3,5000,'','{}','now')", (d,))
    mark_collect_status(c, d, "partial", "now")
    c.commit()
    c.close()

    def fetch_ok(kind, date_str):
        if kind == "zt":
            return ([(f"{i:06d}", "x", {"代码": f"{i:06d}"}) for i in range(50)], 50)
        return ([], 0)

    r = _daily.check_today_quality(db_path=db, today_str=d, fetch_pool_fn=fetch_ok)
    assert r["action"] == "ok"
    assert r["verdict"]["zt"] == 50


def test_pipeline_unrecoverable_returns_block(tmp_path):
    db = make_temp_db(tmp_path)
    d = "20261223"
    c = sqlite3.connect(db)
    record_pool_result(c, d, "zt", None, "now", "timeout")
    record_pool_result(c, d, "zb", [(str(i), "x", {}) for i in range(5)], "now")
    mark_collect_status(c, d, "partial", "now")
    c.close()

    r = _daily.check_today_quality(db_path=db, today_str=d, fetch_pool_fn=lambda k, s: (None, 0))
    assert r["action"] == "block"
    notice = _daily.format_blocked_notice(r["verdict"])
    assert "未发布" in notice and "熔断" in notice
    assert "涨停 0" in notice  # 如实标注库内为 0，但绝不称为"炸板率100%情绪"简报


def test_pipeline_non_trading_day_is_no_data(tmp_path):
    db = make_temp_db(tmp_path)
    r = _daily.check_today_quality(db_path=db, today_str="20261220", fetch_pool_fn=lambda k, s: (None, 0))
    assert r["action"] == "no_data"


def test_dual_channel_git_ok_skips_api(monkeypatch):
    calls = []
    rc, note = _daily.push_with_dual_channel(
        push_git_fn=lambda branch: 0,
        push_api_fn=lambda *a, **k: calls.append(1),
    )
    assert rc == 0 and not calls
    assert "git" in note


def test_dual_channel_git_fails_api_recovers(monkeypatch):
    monkeypatch.setattr(_daily, "write_status", lambda *a, **k: None)
    calls = []

    def fake_api(repo, branch, msg, base):
        calls.append(repo)
        return {"ok": True, "aligned": True}

    rc, note = _daily.push_with_dual_channel(push_git_fn=lambda branch: 1, push_api_fn=fake_api)
    assert rc == 0 and len(calls) == 1
    assert "兜底" in note


def test_dual_channel_both_fail_returns_nonzero(monkeypatch):
    monkeypatch.setattr(_daily, "write_status", lambda *a, **k: None)

    def fail_api(*a, **k):
        raise RuntimeError("github unreachable")

    rc, note = _daily.push_with_dual_channel(push_git_fn=lambda branch: 1, push_api_fn=fail_api)
    assert rc == 1 and "失败" in note
