# -*- coding: utf-8 -*-
"""P24 视图层补丁：#view-concept 概念库视图（热度榜 + 搜索 + 成员懒加载）。"""
import os

BASE = os.path.dirname(os.path.abspath(__file__))


def patch(path, pairs):
    p = os.path.join(BASE, path)
    src = open(p, encoding="utf-8").read()
    for old, new, tag in pairs:
        n = src.count(old)
        assert n == 1, "[FAIL] %s 匹配 %d 次（应为 1）" % (tag, n)
        src = src.replace(old, new, 1)
        print("[OK] %s" % tag)
    open(p, "w", encoding="utf-8", newline="").write(src)


CP_JS = r"""  var CP_DETAIL = null;
  function cpLoadDetail(cb) {
    if (CP_DETAIL) { cb(CP_DETAIL); return; }
    fetch("concepts.json").then(function (r) { return r.json(); }).then(function (j) {
      CP_DETAIL = (j && j.map) ? j.map : {};
      cb(CP_DETAIL);
    }).catch(function () { CP_DETAIL = {}; cb(CP_DETAIL); });
  }
  function cpToggle(code) {
    var row = document.querySelector('tr.cp-row[data-cp="' + code + '"]');
    var wasOpen = row && row.classList.contains("cp-open");
    document.querySelectorAll("tr.cp-member").forEach(function (r) { r.remove(); });
    document.querySelectorAll("tr.cp-open").forEach(function (r) { r.classList.remove("cp-open"); });
    if (wasOpen) return;
    cpLoadDetail(function (map) {
      row = document.querySelector('tr.cp-row[data-cp="' + code + '"]');
      var cons = map[code] || [];
      if (!row) return;
      row.classList.add("cp-open");
      var tr = document.createElement("tr");
      tr.className = "cp-member";
      var td = document.createElement("td");
      td.colSpan = 6;
      var h = '<div class="cp-mem-t">成员 ' + cons.length + ' 只 · 涨停与连板置顶（点击名称看个股深研）</div>' +
        '<table><thead><tr><th>名称</th><th class="num">今日涨幅</th><th>状态</th><th>来源</th></tr></thead><tbody>';
      if (!cons.length) h += '<tr><td colspan="4" class="empty">该概念成员明细待采集（--cons-full 全量补）</td></tr>';
      cons.forEach(function (r) {
        var st = r[3] ? '<span class="pill" style="background:var(--upbg);color:var(--up);">' + (r[4] > 1 ? r[4] + ' 板' : '涨停') + '</span>' : '';
        var src = r[5] === 'zt' ? '<span style="color:var(--amber);">涨停反查</span>' : (r[5] === 'ths_lead' ? '<span style="color:var(--ink3);">领涨</span>' : '<span style="color:var(--ink3);">成分</span>');
        h += '<tr><td>' + stockLink(r[0], r[1] || r[0]) + '</td>' +
          '<td class="num">' + (r[2] > 0 ? "+" : "") + Number(r[2]).toFixed(2) + '%</td>' +
          '<td>' + st + '</td><td>' + src + '</td></tr>';
      });
      h += '</tbody></table>';
      td.innerHTML = h;
      tr.appendChild(td);
      row.parentNode.insertBefore(tr, row.nextSibling);
      applyFolds(tr);
    });
  }
  function renderConcept() {
    if (curView !== "concept") return;
    var box = document.getElementById("cp-body");
    if (!box) return;
    var P = data.conceptlib || {};
    var idx = P.index || [];
    var hot = P.hot || [];
    var hotBox = document.getElementById("cp-hot");
    if (hot.length) {
      var h = '<div class="cp-hot-grid">';
      hot.slice(0, 12).forEach(function (c) {
        h += '<div class="cp-hot-card" data-cp="' + esc(c.code) + '" title="点击查看成员名单">' +
          '<div class="cp-hn">' + esc(c.name) + '</div>' +
          '<div class="cp-hs"><span class="pill" style="background:var(--upbg);color:var(--up);">今日涨停 ' + c.zt_n + '</span>' +
          '<span>成员 ' + c.cons_n + '</span><span class="up num">' + (c.avg > 0 ? "+" : "") + Number(c.avg).toFixed(2) + '%</span></div>' +
          (c.drive ? '<div class="cp-hd">' + esc(c.drive) + '</div>' : '') +
          (c.leaders && c.leaders.length ? '<div class="cp-hl">' + c.leaders.map(function (l) {
            return '<a class="co-link js-stk" data-code="' + esc(l.c) + '" data-name="' + esc(l.n) + '" href="javascript:void(0)">' + esc(l.n) +
              (l.zt ? ' <b>' + l.lb + '板</b>' : ' +' + Number(l.p).toFixed(1) + '%') + '</a>';
          }).join(' · ') + '</div>' : '') + '</div>';
      });
      h += '</div>';
      hotBox.innerHTML = h;
    } else {
      hotBox.innerHTML = '<div class="empty">今日暂无热点概念（涨停/涨幅数据待更新）</div>';
    }
    var q = (document.getElementById("cp-search").value || "").trim().toLowerCase();
    var sort = document.getElementById("cp-sort").value;
    var si = { zt: 3, up: 4, avg: 5, n: 2 }[sort] || 3;
    var rows = idx.filter(function (r) { return !q || r[1].toLowerCase().indexOf(q) >= 0; });
    rows = rows.slice().sort(function (a, b) { return (b[si] || 0) - (a[si] || 0); });
    var cnt = document.getElementById("cp-cnt");
    if (cnt) cnt.textContent = "概念 " + idx.length + (q ? " · 命中 " + rows.length : "") + " · 更新 " +
      (P.updated ? P.updated.slice(4, 6) + "-" + P.updated.slice(6, 8) : "?");
    var html = '<table><thead><tr><th>概念</th><th class="num">成员</th><th class="num">今日涨停</th>' +
      '<th class="num">涨幅≥5%</th><th class="num">平均涨幅</th><th>驱动事件</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr class="cp-row" data-cp="' + esc(r[0]) + '"><td><b>' + esc(r[1]) + '</b></td>' +
        '<td class="num">' + r[2] + '</td>' +
        '<td class="num">' + (r[3] ? '<b>' + r[3] + '</b>' : '0') + '</td>' +
        '<td class="num">' + r[4] + '</td>' +
        '<td class="num">' + (r[5] > 0 ? "+" : "") + Number(r[5]).toFixed(2) + '%</td>' +
        '<td class="cp-drive">' + esc(r[7] || "") + '</td></tr>';
    });
    if (!rows.length) html += '<tr><td colspan="6" class="empty">无匹配概念</td></tr>';
    html += '</tbody></table>';
    box.innerHTML = html;
  }
  document.addEventListener("click", function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest("a.js-stk")) return;
    var t = ev.target && ev.target.closest ? ev.target.closest(".cp-row,.cp-hot-card") : null;
    if (t && t.getAttribute("data-cp")) cpToggle(t.getAttribute("data-cp"));
  });

"""

CP_CSS = r"""
  /* ==========================================================
     P24 · 概念库视图（题材/概念筛选）
     独立 .cp-* 命名空间，只复用既有令牌；成员明细走 concepts.json 懒加载。
     ========================================================== */
  .cp-tools{display:flex; gap:8px; margin:10px 0 12px;}
  #cp-search{flex:1; padding:7px 12px; border:1px solid var(--border); border-radius:var(--bui-radius-md);
    background:var(--surface); color:var(--ink); font-size:var(--bui-type-body); outline:none;}
  #cp-search:focus{border-color:var(--accent);}
  #cp-sort{padding:7px 10px; border:1px solid var(--border); border-radius:var(--bui-radius-md);
    background:var(--surface); color:var(--ink); font-size:var(--bui-type-body);}
  .cp-hot-grid{display:grid; grid-template-columns:repeat(auto-fill, minmax(300px, 1fr)); gap:10px; margin:12px 0 16px;}
  .cp-hot-card{border:1px solid var(--line); border-radius:var(--bui-radius-lg); padding:11px 13px;
    background:var(--surface); cursor:pointer; box-shadow:var(--bui-shadow-card);
    transition:border-color var(--bui-motion), transform var(--bui-motion);}
  .cp-hot-card:hover{border-color:var(--accent); transform:translateY(-1px);}
  .cp-hn{font-size:var(--bui-type-hl); font-weight:600; color:var(--ink);}
  .cp-hs{display:flex; align-items:center; gap:9px; margin-top:5px; font-size:var(--bui-type-c1); color:var(--ink2);}
  .cp-hs .num{font-weight:600;}
  .up{color:var(--up);}
  .cp-hd{font-size:var(--bui-type-c2); color:var(--ink3); margin-top:6px; line-height:var(--bui-type-c2-lh);}
  .cp-hl{margin-top:6px; font-size:var(--bui-type-c1); line-height:1.7;}
  .cp-row{cursor:pointer;}
  .cp-drive{max-width:260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink3); font-size:var(--bui-type-c1);}
  tr.cp-member td{background:var(--bui-bg-secondary); padding:10px 14px;}
  .cp-mem-t{font-size:var(--bui-type-c1); font-weight:600; color:var(--ink2); margin:4px 0 6px;}
  .cp-mem-t + table td{font-size:var(--bui-type-body);}
  @media (max-width:760px){
    .cp-tools{flex-direction:column;}
    #cp-search{width:100%;}
    .cp-hot-grid{grid-template-columns:1fr;}
    .cp-drive{max-width:140px;}
  }
"""

patch("boardlib/template.py", [
    ("""          <div id="pt-body"></div>
        </div>
      </div>""",
     """          <div id="pt-body"></div>
        </div>
      </div>
      <div class="view" id="view-concept" style="display:none">
        <div class="card">
          <div class="toolbar">
            <div class="tb-title">概念库 <span class="cnt" id="cp-cnt"></span></div>
            <div class="tb-tip">同花顺 375 + 新浪 172 概念 · 热度=成员今日涨停/涨幅 · 点击概念展开成员名单</div>
          </div>
          <div id="cp-hot"></div>
          <div class="cp-tools">
            <input id="cp-search" type="text" placeholder="搜索概念：华为昇腾 / 算力 / CPO / 液冷 / 存储芯片 …">
            <select id="cp-sort">
              <option value="zt">按今日涨停数</option>
              <option value="up">按涨幅≥5% 数</option>
              <option value="avg">按平均涨幅</option>
              <option value="n">按成员数</option>
            </select>
          </div>
          <div id="cp-body"></div>
        </div>
      </div>""",
     "01 #view-concept 容器"),
    ("\n</style>", CP_CSS + "\n</style>", "02 .cp-* CSS"),
    ('patterns: ["技术形态", "K"] };', 'patterns: ["技术形态", "K"], concept: ["概念库", "❖"] };', "03 NAV_META"),
    ('{ name: "工具", items: ["screener", "news", "focus", "radar", "patterns"] },',
     '{ name: "工具", items: ["screener", "news", "focus", "radar", "patterns", "concept"] },',
     "04 NAV_GROUPS"),
    ('patterns: "技术形态 · 三类 K 线" };', 'patterns: "技术形态 · 三类 K 线", concept: "题材 · 概念库" };', "05 showView subs"),
    ('var _views = ["stage", "alert", "cycle", "theme", "screener", "news", "focus", "timeline", "radar", "anchor", "patterns"];',
     'var _views = ["stage", "alert", "cycle", "theme", "screener", "news", "focus", "timeline", "radar", "anchor", "patterns", "concept"];',
     "06 _views"),
    ('    ["#pt-body table", "tr", 12, "out"],',
     '    ["#pt-body table", "tr", 12, "out"],\n    ["#cp-body table", "tr", 15, "out"],', "07 FOLD_RULES"),
    ("  function renderPtBar() {", CP_JS + "  function renderPtBar() {", "08 renderConcept JS"),
    ("""    renderPatterns();
    renderPtBar();""",
     """    renderPatterns();
    renderConcept();
    renderPtBar();""",
     "09 renderAll 接线"),
])
print("[DONE] P24 view patch applied")
