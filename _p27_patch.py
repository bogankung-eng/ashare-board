# -*- coding: utf-8 -*-
"""P26-③ 实施补丁：产物瘦身四件套（B1 trend 数组化 / B3 seats 裁剪 / B4 news+radar 拆片懒加载）。
B2（pools 字段白名单）经实测证伪：前端用 13/16 字段，收益 <10KB，跳过不做。"""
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


# ---------------------------------------------------------------- analysis.py
patch("boardlib/analysis.py", [
    # B1 trend.pool 数组化 + 无信号弱条裁剪
    ("""    return {"idx": idx, "pool": pool, "bench20": bench20}""",
     """    # P26-③ 数组化 + 无信号弱条裁剪：14 个字段全部被前端消费，无法删字段；
    # 但「无任何信号且评分低的平庸条目」占大多数且永远沉在列表尾部。前端入口一次性还原。
    _LV = {"弱": 0, "中": 1, "强": 2}
    slim = []
    for r in pool:
        if not (r.get("bull") or r.get("breakout") or r.get("pullback") or r.get("high60")
                or (r.get("score") or 0) >= 6):
            continue
        slim.append([
            r.get("code"), r.get("名称"),
            round(r.get("close") or 0, 2), round(r.get("pct20") or 0, 2),
            round(r.get("rs") or 0, 2), round(r.get("dist52") or 0, 2),
            round(r.get("ma20") or 0, 2), round(r.get("ma60") or 0, 2),
            1 if r.get("bull") else 0, 1 if r.get("breakout") else 0,
            1 if r.get("pullback") else 0, 1 if r.get("high60") else 0,
            _LV.get(r.get("lv"), 0), r.get("score") or 0])
    return {"idx": idx, "pool": slim, "bench20": bench20}""",
     "01 trend.pool 数组化"),
    # B3 seats 瘦身：前端只渲染 lhb 上榜股的席位标签
    ("""    conceptlib, concept_detail = load_conceptlib(conn, days, dates)""",
     """    # P26-③ seats 瘦身：seats.stocks 前端仅用于 lhb 上榜股的席位标签（slice(0,2)），
    # 全量涨停股席位明细从不渲染 → 只保留 lhb 相关股票
    for _d in dates:
        _day = days.get(_d) or {}
        _ext = _day.get("ext") or {}
        _lhb = set()
        for _k in ("lhb_zt", "lhb_top_buy"):
            for _r in _ext.get(_k) or []:
                _c = str(_r.get("代码") or "")
                if _c:
                    _lhb.add(_c)
        _seats = _day.get("seats")
        if _seats:
            _stocks = _seats.get("stocks") or {}
            _seats["stocks"] = {c: v for c, v in _stocks.items() if c in _lhb} if _lhb else {}
    conceptlib, concept_detail = load_conceptlib(conn, days, dates)""",
     "02 seats 瘦身"),
])

# ---------------------------------------------------------------- template.py
patch("boardlib/template.py", [
    # B1 前端入口一次性还原
    ("""  function renderTrend() {
    var tr = data.trend;
    var boxIdx = document.getElementById("trend-idx");""",
     """  function renderTrend() {
    var tr = data.trend;
    if (tr && tr.pool && tr.pool.length && tr.pool[0].length) {  // P26-③ 数组化还原（幂等）
      var LV3 = ["弱", "中", "强"];
      tr.pool = tr.pool.map(function (a) {
        return { code: a[0], "名称": a[1], close: a[2], pct20: a[3], rs: a[4], dist52: a[5],
          ma20: a[6], ma60: a[7], bull: !!a[8], breakout: !!a[9], pullback: !!a[10],
          high60: !!a[11], lv: LV3[a[12] || 0], score: a[13] };
      });
    }
    var boxIdx = document.getElementById("trend-idx");""",
     "03 renderTrend 数组还原"),
    # B4 news 拆片懒加载
    ("""  function renderNews() {
    if (curView !== "news") return;
    var box = document.getElementById("news-body");
    if (!box) return;
    var list = data.news || [];""",
     """  var NEWS_DATA = null;
  function ensureNews(cb) {
    if (NEWS_DATA) { cb(); return; }
    fetch("news.json").then(function (r) { return r.json(); }).then(function (j) {
      NEWS_DATA = j || []; cb();
    }).catch(function () { NEWS_DATA = []; cb(); });
  }
  function renderNews() {
    if (curView !== "news") return;
    var box = document.getElementById("news-body");
    if (!box) return;
    if (!NEWS_DATA) { box.innerHTML = '<div class="empty">资讯加载中…</div>'; ensureNews(renderNews); return; }
    var list = NEWS_DATA;""",
     "04 news 懒加载"),
    # B4 radar 拆片懒加载
    ("""  function renderRadar() {
    if (curView !== "radar") return;
    var box = document.getElementById("radar-body");
    if (!box) return;
    var rd = data.radar || { items: [], tracks: [], status: [], ok: 0, total: 0, zh: 0, updated: "" };""",
     """  var RADAR_DATA = null;
  function ensureRadar(cb) {
    if (RADAR_DATA) { cb(); return; }
    fetch("radar.json").then(function (r) { return r.json(); }).then(function (j) {
      RADAR_DATA = j || { items: [], tracks: [], status: [], ok: 0, total: 0, zh: 0, updated: "" }; cb();
    }).catch(function () { RADAR_DATA = { items: [], tracks: [], status: [], ok: 0, total: 0, zh: 0, updated: "" }; cb(); });
  }
  function renderRadar() {
    if (curView !== "radar") return;
    var box = document.getElementById("radar-body");
    if (!box) return;
    if (!RADAR_DATA) { box.innerHTML = '<div class="empty">雷达加载中…</div>'; ensureRadar(renderRadar); return; }
    var rd = RADAR_DATA;""",
     "05 radar 懒加载"),
])

# ---------------------------------------------------------------- _gen_board.py
patch("_gen_board.py", [
    ("""        except OSError as e:
            print(f"[警告] concepts.json 写入失败 {out_dir}: {e}")""",
     """        except OSError as e:
            print(f"[警告] concepts.json 写入失败 {out_dir}: {e}")
    # P26-③ news/radar 拆片懒加载（主文件不再内嵌，切到对应视图时 fetch）
    news_json = json.dumps(data.pop("news", []), ensure_ascii=False, separators=(",", ":"))
    radar_json = json.dumps(data.pop("radar", {}), ensure_ascii=False, separators=(",", ":"))
    for out_dir in {os.path.dirname(OUT), os.path.join(BASE, "public")}:
        for fname, blob in (("news.json", news_json), ("radar.json", radar_json)):
            try:
                with open(os.path.join(out_dir, fname), "w", encoding="utf-8") as f:
                    f.write(blob)
            except OSError as e:
                print(f"[警告] {fname} 写入失败 {out_dir}: {e}")""",
     "06 news/radar 拆片写盘"),
])
print("[DONE] P26-③ patch applied")
