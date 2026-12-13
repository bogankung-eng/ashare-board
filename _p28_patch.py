# -*- coding: utf-8 -*-
"""P26-⑤ 实施补丁：renderCycle 死代码清理 + RSS 死源自动剔除。
value / screener 按主人裁决保留不动；bench20 审计误判撤回（实测为有效数字）。"""
import os

BASE = os.path.dirname(os.path.abspath(__file__))


def patch(path, pairs):
    p = os.path.join(BASE, path)
    src = open(p, encoding="utf-8").read()
    for old, new, tag in pairs:
        n = src.count(old)
        assert n == 1, "[FAIL] %s 匹配 %d 次（应为 1）" % (tag, n)
        src = src.replace(old, new, 1)
        print("[OK] %s @ %s" % (tag, path))
    open(p, "w", encoding="utf-8", newline="").write(src)


# ---------------------------------------------------------------- ⑤a renderCycle 死函数
app_path = os.path.join(BASE, "boardlib", "tpl", "app.js")
src = open(app_path, encoding="utf-8").read()
i1 = src.index("  function renderCycle() {")
i2 = src.index("  function showView(name) {")
seg = src[i1:i2]
assert "renderCycleView" not in seg and "showView" not in seg.replace("  function showView(name) {", ""), "边界误切"
src = src[:i1] + src[i2:]
print("[OK] renderCycle 死函数删除（- %d bytes）" % (len(seg.encode("utf-8")), ))

# 僵尸段（永假短路）
old_zombie = """    box.innerHTML = html;
    document.getElementById("cycle-card") && (function(){
      var old = document.getElementById("cycle-card");
      if (old) old.innerHTML = "";
    })();
  }"""
new_zombie = """    box.innerHTML = html;
  }"""
assert src.count(old_zombie) == 1, "僵尸段匹配 %d" % src.count(old_zombie)
src = src.replace(old_zombie, new_zombie, 1)
print("[OK] renderCycleView 僵尸清理段删除")
open(app_path, "w", encoding="utf-8", newline="").write(src)

# ---------------------------------------------------------------- ⑤b RSS 死源剔除
patch("_collect.py", [
    ("""        cfg = radar.load_sources()
        items, status = _call_timeout(lambda: radar.fetch_all(cfg), radar.TOTAL_TIMEOUT)""",
     """        cfg = radar.load_sources()
        # P26-⑤ 死源自动剔除：最近 14 天至少 5 次采集且全部失败的源跳过；
        # 每月 1 日全量重试一轮（重置认知，源站可能恢复）。实测死源占比曾达 49~51%。
        dead = set()
        if date_str[8:10] != "01":
            for (sname,) in conn.execute(
                    "SELECT source FROM rss_status WHERE date >= ? GROUP BY source "
                    "HAVING COUNT(*) >= 5 AND SUM(ok) = 0",
                    ((datetime.now() - timedelta(days=14)).strftime("%Y%m%d"),)):
                dead.add(str(sname))
        if dead:
            all_srcs = cfg.get("sources", [])
            cfg["sources"] = [s for s in all_srcs if s.get("name") not in dead]
            print(f"[OK] 资讯雷达剔除 {len(dead)} 个连续失败源（{len(all_srcs)}→{len(cfg['sources'])}）", flush=True)
        items, status = _call_timeout(lambda: radar.fetch_all(cfg), radar.TOTAL_TIMEOUT)""",
     "03 死源剔除"),
    # rss_status 保留期 7 天 → 21 天（支撑 14 天判定窗口）
    ("""        cutoff = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
        conn.execute("DELETE FROM rss_news WHERE pub_time < ?", (cutoff,))
        conn.execute("DELETE FROM rss_status WHERE date < ?", (cutoff.replace("-", ""),))""",
     """        cutoff = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
        conn.execute("DELETE FROM rss_news WHERE pub_time < ?", (cutoff,))
        cutoff21 = (datetime.now() - timedelta(days=21)).strftime("%Y%m%d")
        conn.execute("DELETE FROM rss_status WHERE date < ?", (cutoff21,))  # P26-⑤：21 天窗口支撑死源判定""",
     "04 rss_status 保留期 21 天"),
])
print("[DONE] P26-⑤ patch applied")
