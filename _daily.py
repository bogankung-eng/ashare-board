#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
A股看板每日自动更新：采集 → 质量门禁/自愈补采 → 生成看板 → 双通道推送 → 简报

安全发布顺序（P27 修复 12-18 / 12-21 事故）：
- 门禁阻断（核心池缺失且补采失败）：绝不生成/覆盖/推送线上看板，不输出正常简报，线上保留上一份好数据；
- 门禁降级（辅助数据缺失）：正常生成但注入数据质量提示横幅，简报头部显著提示；
- 推送双通道：git push 短重试失败后自动切 GitHub Git Data API 兜底，并做本地 commit 对象零分叉对齐。
"""
import datetime as _dt
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)
PY = sys.executable

from boardlib.config import DB  # noqa: E402
from boardlib.quality import (  # noqa: E402
    ensure_tables,
    evaluate_day,
    inject_banner,
    repair_and_gate,
)
from boardlib.push_api import PushApiError, push_via_api  # noqa: E402


def run(cmd, cwd=BASE):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    out = (r.stdout or "").strip()
    err = (r.stderr or "").strip()
    if out:
        print(out[-1500:])
    if err:
        print("STDERR:", err[-800:])
    return r.returncode


def write_status(push_rc, attempts_used, note="", extra=None):
    st = {"date": _dt.date.today().isoformat(),
          "time": _dt.datetime.now().strftime("%H:%M:%S"),
          "push_rc": push_rc, "push_attempts": attempts_used, "note": note}
    if extra:
        st.update(extra)
    try:
        with open(os.path.join(BASE, "data", "_daily_status.json"), "w", encoding="utf-8") as f:
            json.dump(st, f, ensure_ascii=False, indent=1)
    except Exception as e:
        print("WARN 状态文件写入失败:", e)


def push_with_retry(branch="main", attempts=2, timeout=45, sleep_fn=time.sleep):
    """git 协议短重试（保留 name 向后兼容）：默认 2 次快速重试后交由 API 兜底，不再睡满 10 分钟黑箱。"""
    env = dict(os.environ)
    env["GCM_INTERACTIVE"] = "never"
    env["GIT_TERMINAL_PROMPT"] = "0"
    backoffs = [5, 15, 30]
    for i in range(1, attempts + 1):
        try:
            r = subprocess.run(["git", "push", "origin", branch], cwd=BASE,
                               capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=timeout, env=env)
            if r.returncode == 0:
                print(f"OK git push 成功（第 {i} 次）")
                return 0
            print(f"FAIL git push（第 {i}/{attempts} 次）: {(r.stderr or '')[-200:]}")
        except subprocess.TimeoutExpired:
            print(f"FAIL git push 超时（第 {i}/{attempts} 次）")
        if i < attempts:
            sleep_fn(backoffs[min(i - 1, len(backoffs) - 1)])
    return 1


def push_with_dual_channel(branch="main", repo="bogankung-eng/ashare-board", message=None,
                           push_git_fn=None, push_api_fn=None, sleep_fn=time.sleep):
    """git push 失败后自动切 GitHub API 兜底。返回 (rc, channel_note)。"""
    push_git_fn = push_git_fn or push_with_retry
    push_api_fn = push_api_fn or push_via_api
    rc = push_git_fn(branch=branch)
    if rc == 0:
        write_status(0, 1, "git push 成功")
        return 0, "git push 成功"

    print("[推送] git 通道失败，自动切换 GitHub API 兜底通道 ...")
    msg = message or f"auto: 每日看板更新 {_dt.date.today()}"
    try:
        res = push_api_fn(repo, branch, msg, BASE)
        write_status(0, 1, f"git 失败后 API 兜底推送成功（本地对齐={res.get('aligned')}）",
                     extra={"push_method": "api_fallback"})
        return 0, f"API 兜底推送成功（本地对齐={res.get('aligned')}）"
    except Exception as e:  # noqa: BLE001
        print(f"[推送] API 兜底亦失败：{type(e).__name__}: {str(e)[:300]}")
        write_status(1, 2, f"git 与 API 推送均失败（本地 commit 未丢）: {str(e)[:150]}")
        return 1, f"推送失败：{e}"


def check_today_quality(db_path=DB, today_str=None, fetch_pool_fn=None):
    """返回 { action: 'ok'|'degraded'|'block'|'no_data', verdict }"""
    today_str = today_str or _dt.date.today().strftime("%Y%m%d")
    conn = sqlite3.connect(db_path)
    try:
        ensure_tables(conn)
        v = evaluate_day(conn, today_str)
        if v["level"] == "no_data":
            return {"action": "no_data", "verdict": v}
        if fetch_pool_fn is None:
            import _collect
            fetch_pool_fn = _collect.fetch_pool
        if v["level"] != "ok":
            v = repair_and_gate(conn, today_str, fetch_pool_fn, max_rounds=2)
        action = {"ok": "ok", "degraded": "degraded", "blocked": "block", "no_data": "no_data"}[v["level"]]
        return {"action": action, "verdict": v}
    finally:
        conn.close()


def format_blocked_notice(verdict):
    lines = [
        "⚠️ 【A股看板数据质量熔断：本次未发布】",
        f"交易日 {verdict['date']} 核心数据未达发布标准，自动补采后仍异常。",
        f"当前库内：涨停 {verdict['zt']} / 跌停 {verdict['dt']} / 炸板 {verdict['zb']}（广度上涨 {verdict['breadth_up']}）",
        "异常项：" + "；".join((verdict.get("all_issues") or verdict.get("issues") or [])[:4]),
        "保护措施：线上保留上一交易日已验证看板，不推送坏数据、不发误导简报。",
        f"手动修复：python _collect.py --date {verdict['date']} --repair-pools",
    ]
    return "\n".join(lines)


def apply_degraded_banner_to_boards(verdict):
    for p in (os.path.join(BASE, "board.html"), os.path.join(BASE, "public", "index.html")):
        if os.path.exists(p):
            html = open(p, encoding="utf-8").read()
            with open(p, "w", encoding="utf-8") as f:
                f.write(inject_banner(html, verdict))


def main():
    print("== 1/5 采集盘后数据 ==")
    rc = run([PY, os.path.join(BASE, "_collect.py")])
    if rc != 0:
        print("!!! 采集进程异常退出，中止（线上保留旧数据）")
        write_status(-1, 0, f"采集进程退出码 {rc}，未发布", extra={"data_blocked": True})
        return 1

    print("== 2/5 数据质量门禁与自动补采 ==")
    q = check_today_quality()
    v = q["verdict"]
    print(f"[门禁] 结果={v['level']}（涨停{v['zt']} 跌停{v['dt']} 炸板{v['zb']}）")
    if q["action"] == "block":
        print(format_blocked_notice(v))
        write_status(-1, 0, "质量门禁阻断：" + "；".join((v.get("all_issues") or v.get("issues") or [])[:3]),
                     extra={"data_blocked": True, "quality_verdict": v["level"]})
        return 2

    print("== 3/5 生成看板 ==")
    if run([PY, os.path.join(BASE, "_gen_board.py")]) != 0:
        print("!!! 生成失败，中止发布")
        write_status(-1, 0, "_gen_board 失败，未推送", extra={"data_blocked": True})
        return 1

    os.makedirs(os.path.join(BASE, "public"), exist_ok=True)
    shutil.copy(os.path.join(BASE, "board.html"), os.path.join(BASE, "public", "index.html"))
    if q["action"] == "degraded":
        apply_degraded_banner_to_boards(v)
        print("[门禁] 已注入降级数据提示横幅")

    print("== 4/5 提交与双通道推送 ==")
    run(["git", "add", "-A"])
    run(["git", "commit", "-m", f"auto: 每日看板更新 {_dt.date.today()}"])
    push_rc, note = push_with_dual_channel()

    print("== 5/5 收盘简报 ==")
    if q["action"] == "degraded":
        print("⚠️ 【数据降级提示】部分非核心数据缺失：" + "；".join((v.get("warns") or [])[:3]) + "（看板已挂质量横幅）\n")
    run([PY, os.path.join(BASE, "_brief.py")])
    print(f"== 完成（{note}）==" if push_rc == 0 else f"!! {note}")
    return 0 if push_rc == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
