
(function () {
  "use strict";
  var data = window.BOARD_DATA;
  var cur = data.dates[data.dates.length - 1];
  var filters = { lb: 0, turnMin: 0, turnMax: 100, seal: "all", zb: "all", inds: {} };

  function fmtDate(d) {
    return d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8);
  }
  function fmtMoney(v) {
    if (v === null || v === undefined) return "-";
    v = Number(v);
    if (v >= 100000000) return (v / 100000000).toFixed(2) + "亿";
    if (v >= 10000) return (v / 10000).toFixed(0) + "万";
    return String(v);
  }
  function fmtSeal(t) {
    if (!t) return "-";
    t = String(t);
    return t.slice(0, 2) + ":" + t.slice(2, 4);
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ===== P16 首屏减弱动效判定（必须在 init 之前求值） ===== */
  var prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function fx(fn) { if (window.gsap && !prefersReduced) fn(window.gsap); }

  /* ===== P16 模块折叠引擎：全站统一「最大展示数 + 查看更多」 =====
     规则 = [容器选择器, 直接子项选择器, 上限]
     用 :scope > 限定直接子项，天然避免嵌套容器互相吞并；表头行自动跳过。 */
  var FOLD_RULES = [
    ["#stage-body", ":scope > .grp", 8, "in"],
    ["#stage-body .grp > table", "tr", 12, "out"],
    ["#promo-body table", "tr", 12, "out"],
    ["#ext-card .mini-list", ":scope > .row", 10, "in"],
    ["#ext-card .sub-box", ":scope > .lhb-row", 10, "in"],
    ["#unlock-body table", "tr", 12, "out"],
    ["#alert-body table", "tr", 15, "out"],
    ["#pt-body table", "tr", 12, "out"],
    ["#cp-body table", "tr", 15, "out"],
    ["#theme-body .grp", ":scope > .theme-row, :scope > .dragon-row", 12, "in"],
    ["#scr-body table", "tr", 20, "out"],
    ["#news-body .tl", ":scope > .tl-item", 15, "in"],
    ["#radar-body", ":scope > .rd-item", 20, "in"],
    ["#anchor-body", ":scope > .an-chain", 6, "in"],
    ["#anchor-body .an-events", ":scope > .an-ev", 6, "in"],
    ["#anchor-body .an-mem", ":scope > .an-chip-mem", 12, "in"],
    ["#focus-body .foc-grid", ":scope > .foc-card", 8, "in"],
    ["#np-body .np-cards", ":scope > .np-card", 8, "in"],
    ["#np-body .np-mems", ":scope > .np-mem", 12, "in"],
    ["#tl-body", ":scope > .tlp-group", 3, "in"],
    ["#tl-body .tlp-group", ":scope > .tlp-sub", 8, "in"],
    ["#tl-body .tlp-chips", ":scope > .chip", 12, "in"],
    ["#cu-body", ":scope > .cu-row", 8, "in"],
    ["#tlp-body .tlp-sec", ":scope > .tlp-node, :scope > .tlp-pnode", 6, "in"],
    ["#tlp-body .tlp-inds", ":scope > .chip", 16, "in"],
    ["#tlp-body .tev-wrap", ":scope > .tev", 30, "out"],
    ["#tlp-body .tlp-days", ":scope > .tlp-day", 12, "out"],
    ["#tlp-body .tlp-matrix table", "tr", 12, "out"],
    ["#trend-pool table", "tr", 20, "out"],
    ["#value-card table", "tr", 20, "out"],
    ["#value-card .theme-grid", ":scope > .theme-card", 8, "in"],
    ["#ind-tags", ":scope > .ind-tag", 16, "in"],
    ["#side-prev", ":scope > .prev-row", 10, "in"],
    ["#datebar", ":scope > .datebtn", 14, "inline"]
  ];
  function applyFolds(root) {
    var base = root || document;
    FOLD_RULES.forEach(function (rule) {
      var boxes = [];
      if (base.matches && base.matches(rule[0])) boxes.push(base);
      Array.prototype.push.apply(boxes, base.querySelectorAll(rule[0]));
      boxes.forEach(function (box) {
        /* 复渲染后旧折叠状态失效 -> 清理旧按钮并重建，避免按钮操作游离节点 */
        if (box._foldState) {
          var alive = box._foldState.hidden.length > 0 &&
            box._foldState.hidden.every(function (n) { return n.isConnected; });
          if (alive) return;
          if (box._foldState.btn && box._foldState.btn.parentNode) {
            box._foldState.btn.parentNode.removeChild(box._foldState.btn);
          }
          box._foldState = null;
        }
        var nodes = Array.prototype.slice.call(box.querySelectorAll(rule[1])).filter(function (n) {
          return !(n.tagName === "TR" && n.querySelector("th"));
        });
        if (nodes.length <= rule[2]) return;
        var hidden = nodes.slice(rule[2]);
        var state = { hidden: hidden, btn: null, open: false, cap: rule[2] };
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "more-btn";
        function paint() {
          btn.innerHTML = state.open
            ? '<span>收起</span><span class="more-ar">&#8963;</span>'
            : '<span>查看更多</span><span class="more-n">' + hidden.length + '</span><span class="more-ar">&#8964;</span>';
        }
        paint();
        hidden.forEach(function (n) { n.classList.add("fold-hidden"); });
        btn.onclick = function () {
          state.open = !state.open;
          hidden.forEach(function (n) { n.classList.toggle("fold-hidden", !state.open); });
          paint();
        };
        state.btn = btn;
        box._foldState = state;
        var mode = rule[3] || "in";
        if (mode === "inline") {
          btn.className = "more-btn more-inline";
          box.appendChild(btn);
        } else if (mode === "out" && box.parentNode) {
          box.parentNode.insertBefore(btn, box.nextSibling);
        } else {
          /* 放进容器内部：按钮不再成为外层 grid 的新列，杜绝整列空白 */
          box.appendChild(btn);
        }
      });
    });
  }

  var histCache = {};
  function toast(msg) {
    var t = document.getElementById("h-toast");
    if (!t) return;
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.style.display = "none"; }, 4000);
  }
  function setDate(d) {
    if (data.days[d]) { cur = d; renderAll(); return; }
    var ym = d.slice(0, 6);
    if (histCache[ym]) {
      Object.keys(histCache[ym]).forEach(function (k) { if (!data.days[k]) data.days[k] = histCache[ym][k]; });
      cur = d; renderAll(); return;
    }
    toast("加载 " + fmtDate(d) + " 历史数据...");
    fetch("data/history/history_" + ym + ".json").then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (j) {
      histCache[ym] = j;
      Object.keys(j).forEach(function (k) { if (!data.days[k]) data.days[k] = j[k]; });
      cur = d; renderAll();
    }).catch(function () {
      toast(fmtDate(d) + " 历史数据加载失败（本地 file:// 打开不支持，请在线访问 pages.dev）");
    });
  }
  window.setDate = setDate;

  function renderDatebar() {
    var bar = document.getElementById("datebar");
    bar.innerHTML = "";
    data.dates.forEach(function (d) {
      var b = document.createElement("button");
      b.className = "datebtn" + (d === cur ? " active" : "");
      b.textContent = fmtDate(d).slice(5);
      b.onclick = function () { setDate(d); };
      bar.appendChild(b);
    });
  }

  function renderSentiment() {
    var day = data.days[cur];
    var s = day.sent;
    var b = day.breadth;
    var sub = "数据截至 " + fmtDate(cur) + " 收盘 · 涨停池/跌停池/炸板池来自东方财富 · 广度来自乐咕乐股";
    document.getElementById("subline").textContent = sub;

    var items = [
      ["涨停", s.zt, b && b.real_zt !== null && b.real_zt !== undefined ? "真实涨停 " + b.real_zt : "连板高度 " + (s.max_lb || 0) + "板"],
      ["跌停", s.dt, b && b.real_dt ? "真实跌停 " + b.real_dt : ""],
      ["炸板", s.zb, "炸板率 " + s.zbrate + "%"],
      ["连板高度", s.max_lb + "板", s.top.length ? (s.top[0]['名称'] + " " + s.top[0].ztstat) : "无连板"],
      ["上涨家数", b ? b.up : "-", b ? "占比 " + (b.total ? Math.round(b.up / b.total * 100) : 0) + "%" : ""],
      ["下跌家数", b ? b.down : "-", b ? "占比 " + (b.total ? Math.round(b.down / b.total * 100) : 0) + "%" : ""],
      ["活跃度", b && b.activity ? b.activity : "-", "市场参与热度"],
    ];
    var html = '<div class="sent-grid">';
    items.forEach(function (it) {
      html += '<div class="sent-item"><div class="label">' + it[0] + '</div><div class="value">' + it[1] + '</div>' +
              (it[2] ? '<div class="subv">' + it[2] + '</div>' : '') + '</div>';
    });
    html += '<div class="sent-item"><div class="label">情绪标签</div><div class="value" style="padding-top:4px;"><span class="tag-big tag-' + s.tag_cls + '">' + s.tag + '</span></div><div class="subv">规则引擎 v0</div></div>';
    html += '</div>';
    // P9: 首次封板时间分布条（早盘含竞价封板占比 = 情绪强度代理）
    var st = day.seal;
    if (st) {
      var sc = {"竞价": "var(--up)", "早盘": "#D4664F", "上午": "var(--amber)", "下午": "#9a8f7d", "尾盘": "#6f675a"};
      var bar = "";
      st.buckets.forEach(function (b) {
        if (!b.n) return;
        bar += '<div style="width:' + b.pct + '%;background:' + sc[b.label] + ';" title="' + b.label + ' ' + b.n + ' 只（' + b.pct + '%）"></div>';
      });
      var legend = st.buckets.filter(function (b) { return b.n; }).map(function (b) {
        return '<span style="display:inline-flex;align-items:center;gap:4px;"><i style="width:8px;height:8px;border-radius:2px;background:' + sc[b.label] + ';display:inline-block;"></i>' + b.label + ' ' + b.n + '</span>';
      }).join(' ');
      html += '<div style="margin-top:12px;">' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);margin-bottom:6px;">封板时间分布 · 竞价+早盘占 <b style="color:' + (st.early_pct >= 50 ? "var(--up)" : "var(--ink)") + '">' + st.early_pct + '%</b> · 尾盘偷袭 ' + st.late_pct + '%</div>' +
        '<div style="display:flex;height:16px;border-radius:var(--bui-radius-sm);overflow:hidden;background:var(--line);">' + bar + '</div>' +
        '<div style="font-size:var(--bui-type-c1);color:var(--ink3);margin-top:5px;">' + legend + '</div>' +
        '</div>';
    }
    document.getElementById("sentiment").innerHTML = html;
  }

  function buildIndTags() {
    var day = data.days[cur];
    var set = {};
    day.pools.zt.forEach(function (r) {
      var ind = r["所属行业"];
      if (ind) set[ind] = (set[ind] || 0) + 1;
    });
    var keys = Object.keys(set).sort(function (a, b) { return set[b] - set[a]; });
    var box = document.getElementById("ind-tags");
    box.innerHTML = "";
    keys.forEach(function (k) {
      var t = document.createElement("span");
      t.className = "ind-tag" + (filters.inds[k] ? " on" : "");
      t.textContent = k + " (" + set[k] + ")";
      t.onclick = function () {
        filters.inds[k] = !filters.inds[k];
        onFilterChange();
      };
      box.appendChild(t);
    });
  }

  function sealToMin(t) {
    if (!t) return 9999;
    t = String(t);
    return parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(2, 4), 10);
  }
  function sealLabel(v) {
    if (v <= 600) return "早盘";
    if (v < 870) return "盘中";
    return "尾盘";
  }

  function filterList(list) {
    return list.filter(function (r) {
      var lb = parseInt(r["连板数"] || 0, 10);
      if (filters.lb === 4 && lb < 4) return false;
      if (filters.lb > 0 && filters.lb < 4 && lb !== filters.lb) return false;
      var turn = Number(r["换手率"] || 0);
      if (turn < filters.turnMin || turn > filters.turnMax) return false;
      if (filters.seal !== "all") {
        var m = sealToMin(r["首次封板时间"]);
        if (filters.seal === "early" && m > 600) return false;
        if (filters.seal === "mid" && (m <= 600 || m >= 870)) return false;
        if (filters.seal === "late" && m < 870) return false;
      }
      if (filters.zb === "0" && parseInt(r["炸板次数"] || 0, 10) !== 0) return false;
      if (filters.zb === "1" && parseInt(r["炸板次数"] || 0, 10) === 0) return false;
      if (Object.keys(filters.inds).length) {
        if (!filters.inds[r["所属行业"]]) return false;
      }
      return true;
    });
  }

  function renderThemes() {
    var day = data.days[cur];
    var box = document.getElementById("themes-card");
    if (!day.themes || !day.themes.length) { box.innerHTML = ""; return; }
    var html = '<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:12px;">' +
      '<div style="font-weight:600; font-size:var(--bui-type-t1);">题材分析 · 板块整体</div>' +
      '<div style="font-size:var(--bui-type-body); color:var(--ink2);">共 ' + day.themes.length + ' 个题材（按行业聚合）</div></div>';
    html += '<div class="theme-grid">';
    day.themes.forEach(function (t) {
      html += '<div class="theme-card">' +
        '<div><span class="tname">' + esc(t['名称']) + '</span>' +
        '<span class="stage-tag st-' + t.stage_cls + '">' + t.stage + '</span>' +
        (t.hl ? '<span class="hl-tag hl-' + t.hl_cls + '">' + t.hl + '</span>' : '') + '</div>' +
        '<div class="tmeta">涨停 <b>' + t.count + '</b> 家 · 高度 ' + t.max_lb + '板 (' + t.lb_names + ')<br>' +
        '封板资金 ' + t.total_seal + '亿 · 龙头 <b>' + esc(t.leader['名称']) + '</b> (' + t.leader.lb + '板)</div>' +
        '</div>';
    });
    html += '</div>';
    if (day.hl && day.hl.text) {
      html += '<div class="hl-card"><b>高低切观察（板块间）</b>：' + esc(day.hl.text) + '<br><b>明日核心变量</b>：' + esc(day.hl.watch) + '</div>';
    }
    box.innerHTML = html;
  }

  function renderPool() {
    var day = data.days[cur];
    var list = filterList(day.pools.zt);
    var groups = {};
    list.forEach(function (r) {
      var lb = Math.min(parseInt(r["连板数"] || 0, 10), 4);
      (groups[lb] = groups[lb] || []).push(r);
    });
    var order = [4, 3, 2, 1];
    var names = { 4: "空间板 · 4板及以上", 3: "三连板", 2: "二连板", 1: "首板" };
    var colors = { 4: "g-lb4", 3: "g-lb3", 2: "g-lb2", 1: "g-lb1" };
    var box = document.getElementById("pool");
    if (!list.length) { box.innerHTML = '<div class="empty">无符合条件的涨停股</div>'; return; }
    var html = '<div style="color:var(--ink2);font-size:var(--bui-type-body);margin-bottom:10px;">共 ' + list.length + ' 只（' +
               (Object.keys(filters.inds).length ? "已按盘口筛选" : "全部") + '）· 悬停延续性标签查看次日策略</div>';
    order.forEach(function (lb) {
      var arr = groups[lb];
      if (!arr) return;
      html += '<div class="grp"><div class="grp-head ' + colors[lb] + '">' + names[lb] + ' <span class="cnt">' + arr.length + ' 只</span></div>';
      html += '<table><tr><th>代码</th><th>名称</th><th>涨幅</th><th>涨停价</th><th>几天几板</th><th>涨停原因</th><th>换手率</th><th>封板资金</th><th>首封</th><th>炸板</th><th>延续性</th></tr>';
      arr.forEach(function (r) {
        var ztstat = r["涨停统计"] ? esc(r["涨停统计"]) : (parseInt(r["连板数"] || 0, 10) + "天" + (r["连板数"] || 0) + "板");
        var an = r["_analysis"] || {};
        var tip = "延续性:" + an.total + "分\n" + an.strat + "\n风控:" + an.risk;
        var at = r["_attr"] || {};
        var attrPill = '';
        if (at.main) {
          var ac = at.main === "题材" ? "at-topic" : (at.main === "资金" ? "at-money" : (at.main === "技术" ? "at-tech" : "at-msg"));
          attrPill = '<span class="attr-pill ' + ac + '" title="题材' + at.topic + '% / 资金' + at.money + '% / 技术' + at.tech + '% / 消息' + at.msg + '%">' + at.main + '</span>';
        }
        html += '<tr>' +
          '<td class="code">' + esc(r["代码"]) + '</td>' +
          '<td>' + nameLink(r) + '</td>' +
          '<td class="up num">' + Number(r["涨跌幅"]).toFixed(2) + '%</td>' +
          '<td class="num">' + Number(r["最新价"]).toFixed(2) + '</td>' +
          '<td>' + ztstat + '</td>' +
          '<td>' + attrPill + ' ' + esc(r["_reason"] || r["所属行业"] || "-") + '</td>' +
          '<td class="num">' + (r["换手率"] !== null && r["换手率"] !== undefined ? Number(r["换手率"]).toFixed(2) + '%' : '-') + '</td>' +
          '<td class="num">' + fmtMoney(r["封板资金"]) + '</td>' +
          '<td class="num">' + fmtSeal(r["首次封板时间"]) + ' <span class="pill ' + (sealLabel(sealToMin(r["首次封板时间"])) === "早盘" ? "pill-zt" : "pill-zb") + '">' + sealLabel(sealToMin(r["首次封板时间"])) + '</span></td>' +
          '<td class="num">' + parseInt(r["炸板次数"] || 0, 10) + '</td>' +
          '<td><span class="pill-lv ' + (an.level_cls || "lv-weak") + ' lv-tip" title="' + esc(tip) + '">' + (an.level || "-") + '</span></td>' +
          '</tr>';
      });
      html += '</table></div>';
    });
    box.innerHTML = html;
  }

  function renderExt() {
    var day = data.days[cur];
    var ext = day.ext;
    var box = document.getElementById("ext-card");
    if (!ext) { box.innerHTML = ""; return; }
    var hasLhb = ext.lhb_top_buy.length > 0;
    var hasFund = ext.fund_in.length > 0;
    var prev = ext.prev;
    if (!hasLhb && !hasFund && !prev) { box.innerHTML = ""; return; }

    var html = "";

    if (prev) {
      var jc = prev.jn / prev.total * 100;
      html += '<div class="prev-stats">' +
        '<div class="prev-stat"><div class="v ' + (jc >= 30 ? "money-in" : "") + '">' + prev.jn_rate + '%</div><div class="l">昨日涨停晋级率</div></div>' +
        '<div class="prev-stat"><div class="v money-in">' + prev.jn + '</div><div class="l">晋级（连板）</div></div>' +
        '<div class="prev-stat"><div class="v">' + prev.db + '</div><div class="l">断板</div></div>' +
        '<div class="prev-stat"><div class="v ' + (prev.avg_pct >= 0 ? "money-in" : "money-out") + '">' + prev.avg_pct + '%</div><div class="l">昨日涨停今均涨</div></div>' +
        '</div>';
      if (prev.matrix && prev.matrix.length) {
        html += '<div class="prev-stats" style="margin-top:8px;">' +
          prev.matrix.map(function (m) {
            return '<div class="prev-stat"><div class="v ' + (m.jn_rate >= 30 ? "money-in" : (m.avg_pct < 0 ? "money-out" : "")) + '">' + m.jn_rate + '%</div><div class="l">' + m.lb + ' ' + m.jn + '/' + m.base + ' · 翻红' + m.red_rate + '% · 均' + (m.avg_pct >= 0 ? "+" : "") + m.avg_pct + '%</div></div>';
          }).join('') + '</div>';
      }
      html += '<div class="two-col">';
      html += '<div class="mini-list"><div style="font-weight:600;font-size:var(--bui-type-body);margin-bottom:4px;">晋级名单（今仍涨停）</div>';
      prev.jn_list.forEach(function (r) {
        html += '<div class="row"><span class="c">' + esc(r["代码"]) + '</span><b>' + esc(r["名称"]) + '</b><span class="money-in">' + Number(r["涨跌幅"]).toFixed(2) + '%</span><span style="color:var(--ink3);">' + esc(r["涨停统计"] || "") + '</span><span style="margin-left:auto;color:var(--ink3);">' + esc(r["所属行业"] || "") + '</span></div>';
      });
      html += '</div>';
      html += '<div class="mini-list"><div style="font-weight:600;font-size:var(--bui-type-body);margin-bottom:4px;">断板名单（今未封住）</div>';
      prev.db_list.forEach(function (r) {
        html += '<div class="row"><span class="c">' + esc(r["代码"]) + '</span><b>' + esc(r["名称"]) + '</b><span class="' + (Number(r["涨跌幅"]) >= 0 ? "money-in" : "money-out") + '">' + Number(r["涨跌幅"]).toFixed(2) + '%</span><span style="margin-left:auto;color:var(--ink3);">' + esc(r["所属行业"] || "") + '</span></div>';
      });
      html += '</div></div>';
    }

    if (hasLhb || hasFund) {
      var seats = day.seats || { stocks: {}, hot: [] };
      var seatTagCls = { "知名游资": "seat-hot", "机构": "seat-org", "量化": "seat-quant", "散户通道": "seat-ret", "其他": "seat-oth" };
      html += '<div class="sub-grid" style="margin-top:12px;">';
      if (hasLhb) {
        html += '<div class="sub-box"><h4>龙虎榜 · 净买额 TOP（' + (ext.lhb_zt.length ? "★涨停+上榜焦点" : "当日上榜") + '）</h4>';
        var list = ext.lhb_zt.length ? ext.lhb_zt : ext.lhb_top_buy;
        list.forEach(function (r) {
          var net = Number(r["龙虎榜净买额"] || 0);
          var st = seats.stocks[r["代码"]] || [];
          var stHtml = st.slice(0, 2).map(function (s) {
            return '<span class="seat-tag ' + (seatTagCls[s.tag] || "seat-oth") + '">' + s.tag + '</span>';
          }).join('');
          html += '<div class="lhb-row"><span class="nm"><b>' + nameLink(r) + '</b> <span class="c">' + esc(r["代码"]) + '</span>' +
            (ext.lhb_zt.indexOf(r) >= 0 ? ' <span class="focus-tag">涨停</span>' : '') + stHtml + '</span>' +
            '<span class="amt ' + (net >= 0 ? "money-in" : "money-out") + '">' + (net >= 0 ? "+" : "") + fmtMoney(net) + '</span></div>';
        });
        html += '</div>';
      }
      if (hasFund) {
        html += '<div class="sub-box"><h4>板块资金流 · 行业净流入 TOP</h4>';
        ext.fund_in.forEach(function (r) {
          html += '<div class="lhb-row"><span class="nm"><b>' + esc(r["行业"]) + '</b> <span style="color:var(--ink3);">' + Number(r["行业-涨跌幅"]).toFixed(2) + '%</span></span>' +
            '<span class="amt money-in">+' + Number(r["净额"]).toFixed(2) + '亿</span></div>';
        });
        html += '<div style="font-weight:600;font-size:var(--bui-type-body);margin:10px 0 2px;">净流出 TOP</div>';
        ext.fund_out.forEach(function (r) {
          html += '<div class="lhb-row"><span class="nm">' + esc(r["行业"]) + '</span>' +
            '<span class="amt money-out">' + Number(r["净额"]).toFixed(2) + '亿</span></div>';
        });
        html += '</div>';
      }
      if (seats.hot && seats.hot.length) {
        html += '<div class="sub-box"><h4>游资动向 · 知名游资今日动作（买卖双向）</h4>';
        seats.hot.forEach(function (r) {
          var cls = r.hist_n >= 3 ? "seat-hot" : "seat-oth";
          var isBuy = r.net > 0;
          html += '<div class="lhb-row"><span class="nm"><b>' + esc(r.name) + '</b> <span class="c">' + esc(r.code) + '</span> ' +
            '<span class="seat-tag ' + cls + '">' + esc(shortSeat(r.seat)) + (r.hist_n ? ' · ' + r.hist_n + '次' : '') +
            (r.hist_win !== null && r.hist_win !== undefined ? ' · 胜率' + r.hist_win + '%' : '') + '</span>' +
            (isBuy ? ' <span class="focus-tag" style="background:var(--redbg);color:var(--red);border-color:rgba(226,85,79,.4);">买</span>' : ' <span class="focus-tag" style="background:var(--greenbg);color:var(--green);border-color:rgba(47,174,118,.4);">卖</span>') +
            '</span>' +
            '<span class="amt ' + (isBuy ? "money-in" : "money-out") + '">' + (isBuy ? "+" : "") + fmtMoney(r.net) + '</span></div>';
        });
        html += '</div>';
      }
      html += '</div>';
    }
    box.innerHTML = html;
  }

  function shortSeat(s) {
    s = String(s || "");
    s = s.replace(/证券股份有限公司|有限责任公司|证券营业部/g, "");
    return s.length > 14 ? s.slice(0, 13) + "…" : s;
  }

  var tFilters = { lv: "all", sig: "all" };

  function renderTrend() {
    var tr = data.trend;
    if (tr && tr.pool && tr.pool.length && tr.pool[0].length) {  // P26-③ 数组化还原（幂等）
      var LV3 = ["弱", "中", "强"];
      tr.pool = tr.pool.map(function (a) {
        return { code: a[0], "名称": a[1], close: a[2], pct20: a[3], rs: a[4], dist52: a[5],
          ma20: a[6], ma60: a[7], bull: !!a[8], breakout: !!a[9], pullback: !!a[10],
          high60: !!a[11], lv: LV3[a[12] || 0], score: a[13] };
      });
    }
    var boxIdx = document.getElementById("trend-idx");
    if (!tr || !tr.idx) { boxIdx.innerHTML = '<div class="empty">趋势数据采集中，今晚 21:30 自动更新后可见</div>'; return; }
    var html = '<div style="font-weight:600; font-size:var(--bui-type-t1); margin-bottom:12px;">指数趋势状态 <span style="font-size:var(--bui-type-body);color:var(--ink2);font-weight:400;">MA20/MA60/MA120 · 基准 20 日涨幅 ' + tr.bench20 + '%</span></div>';
    html += '<div class="idx-grid">';
    Object.keys(tr.idx).forEach(function (nm) {
      var it = tr.idx[nm];
      var cls = it.status === "多头" ? "st-bull" : (it.status === "空头" ? "st-bear" : "st-mix");
      html += '<div class="idx-card"><div class="iname">' + esc(nm) + '</div>' +
        '<div class="ival">' + it.close + '</div>' +
        '<div class="imeta"><span class="' + cls + '">' + it.status + '</span> 20日 ' +
        (it.pct20 >= 0 ? '<span class="money-in">+' : '<span class="money-out">') + it.pct20 + '%</span><br>' +
        'MA20 ' + it.ma20 + ' / MA60 ' + it.ma60 + (it.ma120 ? ' / MA120 ' + it.ma120 : '') + '</div></div>';
    });
    html += '</div>';
    boxIdx.innerHTML = html;

    var list = tr.pool.filter(function (r) {
      if (tFilters.lv === "强" && r.lv !== "强") return false;
      if (tFilters.lv === "中" && r.lv === "弱") return false;
      if (tFilters.sig === "bk" && !r.breakout) return false;
      if (tFilters.sig === "pb" && !r.pullback) return false;
      if (tFilters.sig === "hi" && !r.high60) return false;
      return true;
    });
    var box = document.getElementById("trend-pool");
    if (!list.length) { box.innerHTML = '<div class="empty">无符合条件的趋势候选</div>'; return; }
    var up = list.filter(function (r) { return r.bull; }).length;
    var tRows = list.slice(0, 120);
    html = '<div style="color:var(--ink2);font-size:var(--bui-type-body);margin-bottom:10px;">候选池 ' + list.length + ' 只 · 均线多头 ' + up + ' 只 · 按强度评分排序 · 默认载入前 ' + tRows.length + ' 只（可用上方筛选缩小范围）</div>';
    html += '<table><tr><th>代码</th><th>名称</th><th>现价</th><th>20日涨幅</th><th>RS(超额)</th><th>距52周高</th><th>MA20</th><th>MA60</th><th>信号</th><th>强度</th></tr>';
    tRows.forEach(function (r) {
      var sigs = '';
      if (r.breakout) sigs += '<span class="sig-tag sig-bk">突破</span>';
      if (r.pullback) sigs += '<span class="sig-tag sig-pb">回踩</span>';
      if (r.high60) sigs += '<span class="sig-tag sig-hi">60日新高</span>';
      if (!sigs && r.bull) sigs += '<span class="sig-tag sig-hi">多头</span>';
      html += '<tr>' +
        '<td class="code">' + esc(r.code) + '</td>' +
        '<td>' + nameLink(r) + '</td>' +
        '<td class="num">' + r.close + '</td>' +
        '<td class="num ' + (r.pct20 >= 0 ? "money-in" : "money-out") + '">' + (r.pct20 >= 0 ? "+" : "") + r.pct20 + '%</td>' +
        '<td class="num ' + (r.rs >= 0 ? "money-in" : "money-out") + '">' + (r.rs >= 0 ? "+" : "") + r.rs + '</td>' +
        '<td class="num">' + r.dist52 + '%</td>' +
        '<td class="num">' + r.ma20 + '</td>' +
        '<td class="num">' + r.ma60 + '</td>' +
        '<td>' + (sigs || '<span style="color:var(--ink3);">-</span>') + '</td>' +
        '<td><span class="pill-lv ' + (r.lv === "强" ? "lv-strong" : r.lv === "中" ? "lv-mid" : "lv-weak") + '">' + r.lv + ' · ' + r.score + '</span></td>' +
        '</tr>';
    });
    html += '</table>';
    box.innerHTML = html;
  }

  function renderValue() {
    var v = data.value;
    var box = document.getElementById("value-card");
    if (!v || (!v.pool || !v.pool.length) && (!v.bluechip || !v.bluechip.length)) {
      box.innerHTML = '<div class="empty">价值/蓝筹数据采集中（value_watchlist.json / bluechip_watchlist.json，21:30 自动更新后可见）</div>';
      return;
    }
    var html = '<div style="font-weight:600; font-size:var(--bui-type-t1); margin-bottom:12px;">长线价值 · 估值分位 + 质地体检</div>';

    // 蓝筹股池
    if (v.bluechip && v.bluechip.length) {
      html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:14px 0 8px;">' +
        '<div style="font-weight:600;font-size:var(--bui-type-t2);"><span class="sec-dot"></span>蓝筹股池 <span style="font-size:var(--bui-type-body);color:var(--ink2);font-weight:400;">行业龙头 · ' + v.bluechip.length + ' 只（bluechip_watchlist.json）</span></div>' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);">评分侧重：估值3 + ROE3 + 市值2 + 负债率2</div></div>';
      html += '<table><tr><th>代码</th><th>名称</th><th>总市值</th><th>PE(TTM)</th><th>PE分位</th><th>PB</th><th>估值</th><th>ROE</th><th>负债率</th><th>评级</th></tr>';
      v.bluechip.forEach(function (r) {
        html += '<tr>' +
          '<td class="code">' + esc(r.code) + '</td>' +
          '<td>' + nameLink(r) + '</td>' +
          '<td class="num">' + (r.mv !== null && r.mv !== undefined ? (r.mv >= 10000 ? (r.mv / 10000).toFixed(2) + '万亿' : r.mv.toFixed(0) + '亿') : '-') + '</td>' +
          '<td class="num">' + (r.pe_ttm !== null && r.pe_ttm !== undefined ? r.pe_ttm : '-') + '</td>' +
          '<td class="num">' + r.pe_pct + '%</td>' +
          '<td class="num">' + (r.pb !== null && r.pb !== undefined ? r.pb : '-') + '</td>' +
          '<td><span class="stage-tag st-' + (r.val_cls === "good" ? "good" : r.val_cls === "warn" ? "warn" : "flat") + '">' + r.val_tag + '</span></td>' +
          '<td class="num">' + (r.roe !== null && r.roe !== undefined ? r.roe + '%' : '-') + '</td>' +
          '<td class="num">' + (r.debt !== null && r.debt !== undefined ? r.debt + '%' : '-') + '</td>' +
          '<td><span class="pill-lv ' + r.lv_cls + '">' + r.lv + ' · ' + r.score + '</span></td>' +
          '</tr>';
      });
      html += '</table>';
    }

    // 科技成长池（AI 硬件链）
    if (v.growth && v.growth.length) {
      html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:14px 0 8px;">' +
        '<div style="font-weight:600;font-size:var(--bui-type-t2);"><span class="sec-dot"></span>科技成长池 <span style="font-size:var(--bui-type-body);color:var(--ink2);font-weight:400;">AI 硬件链 · ' + v.growth.length + ' 只（growth_watchlist.json）</span></div>' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);">评分侧重：估值3 + ROE3 + 成长2 + 负债率2</div></div>';
      html += '<table><tr><th>代码</th><th>名称</th><th>PE(TTM)</th><th>PE分位</th><th>估值</th><th>ROE</th><th>营收增速</th><th>负债率</th><th>评级</th></tr>';
      v.growth.forEach(function (r) {
        html += '<tr>' +
          '<td class="code">' + esc(r.code) + '</td>' +
          '<td>' + nameLink(r) + '</td>' +
          '<td class="num">' + (r.pe_ttm !== null && r.pe_ttm !== undefined ? r.pe_ttm : '-') + '</td>' +
          '<td class="num">' + r.pe_pct + '%</td>' +
          '<td><span class="stage-tag st-' + (r.val_cls === "good" ? "good" : r.val_cls === "warn" ? "warn" : "flat") + '">' + r.val_tag + '</span></td>' +
          '<td class="num">' + (r.roe !== null && r.roe !== undefined ? r.roe + '%' : '-') + '</td>' +
          '<td class="num ' + (r.rev_g !== null && r.rev_g !== undefined && r.rev_g > 0 ? "money-in" : "") + '">' + (r.rev_g !== null && r.rev_g !== undefined ? r.rev_g + '%' : '-') + '</td>' +
          '<td class="num">' + (r.debt !== null && r.debt !== undefined ? r.debt + '%' : '-') + '</td>' +
          '<td><span class="pill-lv ' + r.lv_cls + '">' + r.lv + ' · ' + r.score + '</span></td>' +
          '</tr>';
      });
      html += '</table>';
    }

    // 价值池
    if (v.pool && v.pool.length) {
      html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:14px 0 8px;">' +
        '<div style="font-weight:600;font-size:var(--bui-type-t2);"><span class="sec-dot"></span>价值股池 <span style="font-size:var(--bui-type-body);color:var(--ink2);font-weight:400;">低估值 + 高质地 · ' + v.pool.length + ' 只（value_watchlist.json）</span></div>' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);">评分：估值3 + ROE3 + 负债率2 + 成长/现金流2</div></div>';
      html += '<table><tr><th>代码</th><th>名称</th><th>现价</th><th>PE(TTM)</th><th>PE分位</th><th>PB</th><th>估值</th><th>ROE</th><th>ROE均</th><th>负债率</th><th>现金流回报</th><th>评级</th></tr>';
      v.pool.forEach(function (r) {
        html += '<tr>' +
          '<td class="code">' + esc(r.code) + '</td>' +
          '<td>' + nameLink(r) + '</td>' +
          '<td class="num">' + r.close + '</td>' +
          '<td class="num">' + (r.pe_ttm !== null && r.pe_ttm !== undefined ? r.pe_ttm : '-') + '</td>' +
          '<td class="num">' + r.pe_pct + '%</td>' +
          '<td class="num">' + (r.pb !== null && r.pb !== undefined ? r.pb : '-') + '</td>' +
          '<td><span class="stage-tag st-' + (r.val_cls === "good" ? "good" : r.val_cls === "warn" ? "warn" : "flat") + '">' + r.val_tag + '</span></td>' +
          '<td class="num">' + (r.roe !== null && r.roe !== undefined ? r.roe + '%' : '-') + '</td>' +
          '<td class="num">' + (r.roe_avg !== null && r.roe_avg !== undefined ? r.roe_avg + '%' : '-') + '</td>' +
          '<td class="num">' + (r.debt !== null && r.debt !== undefined ? r.debt + '%' : '-') + '</td>' +
          '<td class="num">' + (r.cf_roa !== null && r.cf_roa !== undefined ? r.cf_roa + '%' : '-') + '</td>' +
          '<td><span class="pill-lv ' + r.lv_cls + '">' + r.lv + ' · ' + r.score + '</span></td>' +
          '</tr>';
      });
      html += '</table>';
    }
    // 低位潜力股（行业分组）
    if (data.lowpos && data.lowpos.groups && data.lowpos.groups.length) {
      html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:14px 0 8px;">' +
        '<div style="font-weight:600;font-size:var(--bui-type-t2);"><span class="sec-dot"></span>低位潜力股 <span style="font-size:var(--bui-type-body);color:var(--ink2);font-weight:400;">距52周高回落25%+ · 近期活跃 · 基本面不烂 · ' + data.lowpos.total + ' 只</span></div>' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);">评分：低位3 + 活跃3 + ROE2 + 题材热度3</div></div>';
      html += '<div class="theme-grid">';
      data.lowpos.groups.forEach(function (g) {
        html += '<div class="theme-card"><div class="tname">' + esc(g.ind) +
          ' <span class="stage-tag st-good" style="margin-left:6px;">热度' + g.heat + '</span>' +
          ' <span style="font-size:var(--bui-type-c1);color:var(--ink2);font-weight:400;">' + g.n + ' 只</span></div><div class="tmeta">';
        g.stocks.forEach(function (s) {
          var mvTxt = s.mv !== null && s.mv !== undefined ? (s.mv >= 10000 ? (s.mv / 10000).toFixed(2) + '万亿' : s.mv.toFixed(0) + '亿') : '-';
          html += '<div style="padding:2px 0;display:flex;justify-content:space-between;gap:6px;align-items:center;">' +
            '<span>' + nameLink(s) + '</span>' +
            '<span style="color:var(--ink3);font-size:var(--bui-type-c1);">回落' + s.dist52 + '% · ROE' + s.roe + '% · ' + mvTxt + '</span>' +
            '<span class="pill-lv ' + (s.score >= 8 ? "lv-strong" : s.score >= 6 ? "lv-mid" : "lv-weak") + '">' + s.score + '</span></div>';
        });
        html += '</div></div>';
      });
      html += '</div>';
    }

    html += '<div style="font-size:var(--bui-type-c1);color:var(--ink3);margin-top:10px;">估值分位 = 当前 PE(TTM)/PB 在近 5 年中的百分位（越低越便宜）。股息视角待补。</div>';
    box.innerHTML = html;
  }

  function renderMovement() {
    var mv = data.movement;
    var box = document.getElementById("mov-card");
    if (!mv || !mv.alerts || !mv.alerts.length) {
      box.innerHTML = '<div style="font-weight:600;font-size:var(--bui-type-t1);margin-bottom:8px;">异动监管监测</div><div class="empty">当前候选池无异动标的（20日+100% / 30日+200% 阈值）</div>';
      return;
    }
    var gc = mv.gauge.cls === "danger" ? "st-danger" : (mv.gauge.cls === "warn" ? "st-warn" : "st-good");
    var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
      '<div style="font-weight:600;font-size:var(--bui-type-t1);">异动监管监测</div>' +
      '<span class="stage-tag ' + gc + '">' + esc(mv.gauge.text) + '</span></div>';
    html += '<table><tr><th>代码</th><th>名称</th><th>20日涨幅</th><th>30日涨幅</th><th>触发</th><th>风险</th><th>监管动态</th></tr>';
    mv.alerts.slice(0, 12).forEach(function (a) {
      var lvCls = a.level === "T2" ? "st-danger" : (a.level === "T1" ? "st-warn" : "st-flat");
      var rkCls = a.risk_cls === "danger" ? "st-danger" : (a.risk_cls === "warn" ? "st-warn" : "st-flat");
      var regHtml = a.regs.length ? a.regs.map(function (e) {
        return '<span class="seat-tag seat-org">' + esc(e.type) + (e.date ? ' ' + esc(e.date) : '') + '</span>';
      }).join('') : '<span style="color:var(--ink3);">-</span>';
      html += '<tr>' +
        '<td class="code">' + esc(a.code) + '</td>' +
        '<td><b>' + esc(a['名称']) + '</b></td>' +
        '<td class="num ' + (a.g20 >= 0 ? "money-in" : "money-out") + '">+' + a.g20 + '%</td>' +
        '<td class="num ' + (a.g30 >= 0 ? "money-in" : "money-out") + '">+' + a.g30 + '%</td>' +
        '<td><span class="stage-tag ' + lvCls + '">' + a.level + '</span></td>' +
        '<td><span class="stage-tag ' + rkCls + '">' + a.risk + '</span></td>' +
        '<td>' + regHtml + '</td>' +
        '</tr>';
    });
    html += '</table>';
    html += '<div style="font-size:var(--bui-type-c1);color:var(--ink3);margin-top:8px;">触发口径：20 交易日内累计涨幅 ≥100% 为 T1，≥90% 为 T0 观察；30 日 ≥200% 为 T2，≥180% 为 T0。监管动态清单（reg_watch.json）人工维护，命中标的自动升级「监管叠加」风险。</div>';
    box.innerHTML = html;
  }

  function renderLeaders() {
    var ld = data.days[cur].leaders;
    var box = document.getElementById("leader-card");
    if (!ld || !ld.emo) { box.innerHTML = ""; return; }
    var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">' +
      '<div style="font-weight:600;font-size:var(--bui-type-t1);">龙头标识 · 总龙 / 情绪龙</div>' +
      '<div style="font-size:var(--bui-type-body);color:var(--ink2);">四维评分：连板高度40 · 辨识度20 · 资金号召力20 · 带动效应20</div></div>';
    html += '<div class="sub-grid">';
    var t = ld.total;
    html += '<div class="sub-box"><h4><span class="leader-badge lb-total">总龙头</span> 周期核心标杆</h4>';
    if (t) {
      html += '<div style="font-size:var(--bui-type-t1);font-weight:600;margin:4px 0;">' + esc(t['名称']) +
        ' <span class="c" style="font-size:var(--bui-type-body);color:var(--ink3);">' + esc(t.code) + '</span></div>' +
        '<div style="font-size:var(--bui-type-body);color:var(--ink2);">近5日累计连板强度 ' + t.acc + '（' + t.days + ' 日上榜）' +
        (t.today ? ' · <span class="pill pill-zt">今日涨停</span>' : ' · <span class="pill" style="background:var(--amberbg);color:var(--amber);border:1px solid rgba(232,162,58,.4);">今日断板</span>') + '</div>';
    } else { html += '<div style="color:var(--ink3);font-size:var(--bui-type-hl);">数据不足</div>'; }
    html += '</div>';
    var e = ld.emo;
    html += '<div class="sub-box"><h4><span class="leader-badge lb-emo">情绪龙头</span> 当下风向标</h4>';
    html += '<div style="font-size:var(--bui-type-t1);font-weight:600;margin:4px 0;">' + esc(e['名称']) +
      ' <span class="c" style="font-size:var(--bui-type-body);color:var(--ink3);">' + esc(e.code) + '</span></div>' +
      '<div style="font-size:var(--bui-type-body);color:var(--ink2);">' + e.lb + ' 板 · 评分 ' + e.score +
      '（高度' + e.h + ' 辨识' + e.dis + ' 资金' + e.money + ' 带动' + (e.drive + e.follow) + '）· ' + esc(e.ind) + '</div>';
    html += '</div>';
    html += '</div>';

    html += '<div style="margin-top:12px;">';
    (ld.signals || []).forEach(function (s) {
      var sc = s.cls === "danger" ? "st-danger" : (s.cls === "warn" ? "st-warn" : (s.cls === "good" ? "st-good" : "st-flat"));
      html += '<div style="padding:7px 12px;margin-bottom:6px;border-radius:var(--bui-radius-md);border:1px solid var(--line);background:var(--card);font-size:var(--bui-type-hl);"><span class="stage-tag ' + sc + '" style="margin-right:8px;">' + (s.cls === "danger" ? "警示" : s.cls === "warn" ? "关注" : s.cls === "good" ? "机会" : "稳定") + '</span>' + esc(s.text) + '</div>';
    });
    html += '</div>';
    box.innerHTML = html;
  }

  function emLink(code) {
    var c = String(code || "");
    var pre = c.indexOf("6") === 0 ? "sh" : "sz";
    return "https://quote.eastmoney.com/" + pre + c + ".html";
  }
  function nameLink(r) {
    var code = r["代码"] || r["code"] || "";
    var nm = r["名称"] || r["name"] || code || "";
    var name = esc(nm);
    var attr = esc(nm).replace(/"/g, "&quot;");
    return '<a href="' + emLink(code) + '" target="_blank" rel="noopener" class="co-link js-stk" data-code="' + esc(code) + '" data-name="' + attr + '" title="点击查看个股深研（Ctrl/&#8984;+点击直达东财）">' + name + '</a>';
  }

  function renderDragons() {
    var dr = data.days[cur].dragons;
    var box = document.getElementById("dragon-card");
    if (!dr || !dr.pool || !dr.pool.length) { box.innerHTML = ""; return; }
    var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">' +
      '<div style="font-weight:600;font-size:var(--bui-type-t1);">潜龙识别 · 新龙晋级候选</div>' +
      '<div style="font-size:var(--bui-type-body);color:var(--ink2);">五维评分：量价健康3 · 题材空间2 · 梯队卡位2 · 资金承接2 · 分歧转一致1（晋级2板 → 新龙观察）</div></div>';
    html += '<table><tr><th>代码</th><th>名称</th><th>板数</th><th>题材</th><th>换手</th><th>封板资金</th><th>炸板</th><th>评分</th><th>量价</th><th>题材</th><th>卡位</th><th>承接</th><th>转一致</th></tr>';
    dr.pool.forEach(function (c) {
      html += '<tr>' +
        '<td class="code">' + esc(c.code) + '</td>' +
        '<td>' + nameLink(c) + '</td>' +
        '<td>' + c.lb + '板</td>' +
        '<td>' + esc(c.ind) + '</td>' +
        '<td class="num">' + c.turn + '%</td>' +
        '<td class="num">' + fmtMoney(c.fund) + '</td>' +
        '<td class="num">' + c.zb + '</td>' +
        '<td><span class="pill-lv ' + (c.score >= 8 ? "lv-strong" : "lv-mid") + '">' + c.score + '分</span></td>' +
        '<td class="num">' + c.v + '</td><td class="num">' + c.s2 + '</td><td class="num">' + c.s3 + '</td><td class="num">' + c.s4 + '</td><td class="num">' + c.s5 + '</td>' +
        '</tr>';
    });
    html += '</table>';
    box.innerHTML = html;
  }

  function renderCycle() {
    var box = document.getElementById("cycle-card");
    if (!box) return;
    var ds = (data.dates || []).filter(function (d) { return data.days[d]; }).slice(-10);
    if (ds.length < 3) { box.innerHTML = '<div style="font-weight:600;font-size:var(--bui-type-t1);">情绪周期轨迹</div><div class="empty">数据积累中</div>'; return; }
    var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
      '<div style="font-weight:600;font-size:var(--bui-type-t1);">情绪周期轨迹 <span style="font-size:var(--bui-type-c1);color:var(--ink3);font-weight:400;">近' + ds.length + '个交易日 · 涨停/跌停柱 + 最高板 + 情绪标签</span></div></div>';
    var maxN = 1;
    ds.forEach(function (d) {
      var s = data.days[d].sent;
      maxN = Math.max(maxN, s.zt, s.dt);
    });
    html += '<div class="cycle-wrap">';
    ds.forEach(function (d) {
      var s = data.days[d].sent;
      var ztH = Math.max(3, Math.round(s.zt / maxN * 74));
      var dtH = Math.max(3, Math.round(s.dt / maxN * 74));
      var tagCls = "tag-" + (s.tag_cls || "flat");
      var cur = (d === data.dates[data.dates.length - 1]);
      html += '<div class="cycle-day' + (cur ? ' cycle-cur' : '') + '" title="' + d + ' 涨停' + s.zt + ' 跌停' + s.dt + ' ' + s.tag + '">' +
        '<div class="c-bars">' +
        '<div class="c-bar zt" style="height:' + ztH + 'px"></div>' +
        '<div class="c-bar dt" style="height:' + dtH + 'px"></div>' +
        '</div>' +
        '<div class="c-maxlb">' + (s.max_lb > 0 ? s.max_lb + '板' : '-') + '</div>' +
        '<span class="c-tag ' + tagCls + '">' + (s.tag.length > 4 ? s.tag.slice(0, 4) : s.tag) + '</span>' +
        '<div class="c-label">' + d.slice(4) + '</div>' +
        '</div>';
    });
    html += '</div>';
    html += '<div class="cycle-hint">柱高 = 涨停(红)/跌停(绿)家数 · 数字 = 当日最高板 · 标签 = 情绪状态（当前日高亮）</div>';
    box.innerHTML = html;
  }

  var curView = "stage";

  var focusTab = "focus";
  window.setFocusTab = function (t) {
    focusTab = t;
    document.querySelectorAll(".scr-btn[data-f]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-f") === t);
    });
    ["focus", "np", "tlp", "cu"].forEach(function (k) {
      var el = document.getElementById("ftab-" + k);
      if (el) el.style.display = (k === t ? "" : "none");
    });
  };

  function showView(name) {
    curView = name;
    document.querySelectorAll(".view").forEach(function (v) { v.style.display = "none"; });
    var el = document.getElementById("view-" + name);
    if (el) {
      el.style.display = "";
      if (window.gsap && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
        gsap.fromTo(el, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: "power2.out", clearProps: "all" });
      }
    }
    document.querySelectorAll(".mod-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-mod") === name);
    });
    var subs = { stage: "短线 · 涨停梯队", alert: "短线 · 异动预警", cycle: "短线 · 周期结构", theme: "短线 · 主线龙头", screener: "多因子选股器", news: "公告资讯", focus: "短线 · 聚焦·字辈·题材库", timeline: "短线 · 情绪·强弱·节点", radar: "消息面 · 12 赛道", anchor: "跨周期 · 锚定链", patterns: "技术形态 · 三类 K 线", concept: "题材 · 概念库" };
    var s = document.getElementById("brand-sub");
    if (s) s.textContent = subs[name] || "A股复盘台";
    if (window.history) { try { history.replaceState(null, "", "#" + name); } catch (e) {} }
    renderAll();
  }
  window.showView = showView;

  var NAV_META = { stage: ["涨停梯队", "□"], alert: ["异动预警", "△"], cycle: ["情绪周期", "∿"], theme: ["主线龙头", "★"], timeline: ["时间线", "⌛"], screener: ["选股器", "◎"], news: ["公告资讯", "❐"], focus: ["聚焦挖掘", "◉"], radar: ["资讯雷达", "◈"], anchor: ["锚定链", "⌁"], patterns: ["技术形态", "K"], concept: ["概念库", "❖"] };
  var NAV_GROUPS = [
    { name: "短线复盘", items: ["stage", "alert", "cycle", "theme", "timeline"] },
    { name: "关系链", items: ["anchor"] },
    { name: "工具", items: ["screener", "news", "focus", "radar", "patterns", "concept"] },
  ];
  window.toggleNavGroup = function (id) {
    var g = document.getElementById(id);
    if (g) g.classList.toggle("fold");
  };

  function renderNavModules() {
    var box = document.getElementById("nav-modules");
    if (!box) return;
    var h = "";
    NAV_GROUPS.forEach(function (g, gi) {
      var gid = "navg-" + gi;
      h += '<div class="nav-group" id="' + gid + '"><div class="nav-gt" onclick="toggleNavGroup(\'' + gid + '\')"><span class="nav-caret">▾</span>' + g.name + '</div>';
      g.items.forEach(function (k) {
        var m = NAV_META[k];
        h += '<div class="mod-btn sub' + (curView === k ? " active" : "") + '" data-mod="' + k + '" onclick="showView(\'' + k + '\')"><span class="ic">' + m[1] + '</span>' + m[0] + '</div>';
      });
      h += '</div>';
    });
    h += '<div class="nav-group" id="navg-x"><div class="nav-gt" onclick="toggleNavGroup(\'navg-x\')"><span class="nav-caret">▾</span>跨周期</div>';
    h += '<div class="mod-btn sub" data-mod="trend" onclick="document.getElementById(\'tab-trend\').click()"><span class="ic">∥</span>中长线</div>';
    h += '<div class="mod-btn sub" data-mod="value" onclick="document.getElementById(\'tab-value\').click()"><span class="ic">◇</span>长线价值</div></div>';
    box.innerHTML = h;
  }

  function deltaBadge(cur, prev) {
    if (cur === null || cur === undefined) return '<span class="d-none">-</span>';
    var s = (typeof cur === "number" ? cur.toFixed(1) : cur) + "%";
    if (prev === null || prev === undefined) return '<span class="d-flat">' + s + '</span>';
    var diff = Math.round((cur - prev) * 10) / 10;
    var cls = diff > 0 ? "d-up" : (diff < 0 ? "d-dn" : "d-flat");
    var arrow = diff > 0 ? "↑" : (diff < 0 ? "↓" : "→");
    var t = ' title="昨日 ' + (typeof prev === "number" ? prev.toFixed(1) : prev) + '%"';
    return '<span class="' + cls + '"' + t + '>' + s + arrow + '</span>';
  }

  function renderPromotion() {
    var box = document.getElementById("promo-body");
    if (!box) return;
    var rows = data.promotion || [];
    if (!rows.length) { box.innerHTML = '<div class="empty">数据不足（需至少 2 个交易日）</div>'; return; }
    var pc = document.getElementById("promo-cnt");
    if (pc) pc.textContent = "共 " + rows.length + " 个板块";
    var html = '<table><thead><tr><th>板块</th><th class="num">涨停</th><th class="num">首板</th><th class="num">首板率</th>' +
      '<th class="num">一进二</th><th class="num">二进三</th><th class="num">三进四</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr>' +
        '<td><b>' + esc(r.ind) + '</b></td>' +
        '<td class="num">' + r.n + '</td>' +
        '<td class="num">' + r.fb + '</td>' +
        '<td class="num">' + deltaBadge(r.fb_rate, r.fb_prev) + '</td>' +
        '<td class="num">' + (r.j12_rate !== null ? deltaBadge(r.j12_rate, r.j12_prev) : '<span class="d-none">-</span>') + '<span class="d-base">' + r.j12 + '/' + '</span></td>' +
        '<td class="num">' + (r.j23_rate !== null ? deltaBadge(r.j23_rate, r.j23_prev) : '<span class="d-none">-</span>') + '</td>' +
        '<td class="num">' + (r.j34_rate !== null ? deltaBadge(r.j34_rate, r.j34_prev) : '<span class="d-none">-</span>') + '</td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    html += '<div class="cycle-hint">首板率 = 该板块首板数/涨停数；一进二 = 昨日首板今日晋级2板的比例（按代码匹配，归属今日板块）；↑红 = 较昨日走强</div>';
    box.innerHTML = html;
    fx(function (g) { g.from(box.querySelectorAll("tbody tr"), { autoAlpha: 0, y: 8, duration: 0.3, stagger: 0.02, ease: "power2.out", clearProps: "all" }); });
  }

  function renderStage() {
    if (curView !== "stage") return;
    var box = document.getElementById("stage-body");
    if (!box) return;
    var day = data.days[cur];
    var zt = filterList(day.pools.zt || []);
    var total = (day.pools.zt || []).length;
    var groups = {};
    zt.forEach(function (r) {
      var lb = parseInt(r["连板数"] || 0, 10);
      if (lb < 1) return;
      var key = lb >= 7 ? "7+" : String(lb);
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });
    var keys = Object.keys(groups).map(function (k) { return k === "7+" ? 8 : parseInt(k, 10); }).sort(function (a, b) { return b - a; });
    var showCnt = zt.length;
    var cntEl = document.getElementById("stage-cnt");
    if (cntEl) cntEl.textContent = "共 " + showCnt + " 只 / 全市场 " + total + " 只";
    var tipEl = document.getElementById("stage-tip");
    if (tipEl) tipEl.textContent = "按连板高度分组 · 每组默认 8 只 · 点击「查看更多」展开";
    var html = "";
    keys.forEach(function (k) {
      var key = k >= 7 ? "7+" : String(k);
      var lst = groups[key];
      var cls = k >= 7 ? "g-lb7" : (k >= 5 ? "g-lb5" : (k >= 4 ? "g-lb4" : (k >= 3 ? "g-lb3" : (k >= 2 ? "g-lb2" : "g-lb1"))));
      var tcls = k >= 7 ? "t-lb7" : (k >= 5 ? "t-lb5" : (k >= 4 ? "t-lb4" : (k >= 3 ? "t-lb3" : (k >= 2 ? "t-lb2" : "t-lb1"))));
      html += '<div class="grp">';
      html += '<div class="grp-head ' + cls + '"><span class="lb-tag ' + tcls + '">' + key + '连板</span><span class="cnt">' + lst.length + ' 只</span></div>';
      html += '<table><tr><th>名称</th><th>梯队</th><th>评分</th><th>涨停原因</th><th>换手</th><th>封成比</th><th>形态</th></tr>';
      lst.forEach(function (r) {
        var at = r["_attr"] || {};
        var attrPill = at.main ? '<span class="attr-pill at-' + (at.main === "题材" ? "topic" : at.main === "资金" ? "money" : at.main === "技术" ? "tech" : "msg") + '">' + at.main + '</span>' : "";
        var an = r["_analysis"] || {};
        var sealN = r["封成比"] || r["封板资金"];
        html += '<tr>' +
          '<td>' + nameLink(r) + '</td>' +
          '<td><span class="pill ' + (k >= 5 ? "pill-zt" : "pill-zb") + '">' + k + '天' + k + '板</span></td>' +
          '<td class="num"><b>' + (an.total || "-") + '</b></td>' +
          '<td style="max-width:280px;white-space:normal;">' + attrPill + ' ' + esc(r["_reason"] || r["所属行业"] || "-") + '</td>' +
          '<td class="num">' + (r["换手率"] !== null && r["换手率"] !== undefined ? Number(r["换手率"]).toFixed(2) + "%" : "-") + '</td>' +
          '<td class="num">' + fmtMoney(r["封板资金"]) + '</td>' +
          '<td><span class="pill ' + (an.level_cls === "lv-strong" ? "pill-zt" : (an.level_cls === "lv-mid" ? "pill-zb" : "")) + '">' + (an.level || "-") + '</span></td>' +
          '</tr>';
      });
      html += '</table></div>';
    });
    if (!keys.length) html = '<div class="empty">今日无涨停梯队数据</div>';
    box.innerHTML = html;
  }

  var CP_DETAIL = null;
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
  var cpSearch = document.getElementById("cp-search");
  if (cpSearch) cpSearch.addEventListener("input", function () { renderConcept(); });
  var cpSort = document.getElementById("cp-sort");
  if (cpSort) cpSort.addEventListener("change", function () { renderConcept(); });

  function renderPtBar() {
    var bar = document.getElementById("pt-alert-bar");
    if (!bar) return;
    var ev = (data.patterns || {}).today_events || [];
    if (!ev.length) { bar.innerHTML = ""; return; }
    var LBL = { refirst: "再次首板", engulf: "大阴反包", mareb: "均线反包" };
    bar.innerHTML = '<div class="pt-alert">⚑ 今日形态触发 <b>' + ev.length + '</b> 只 · ' +
      ev.map(function (e) {
        return '<a class="co-link js-stk" data-code="' + esc(e.code) + '" data-name="' + esc(e.name) + '" href="javascript:void(0)"><b>' + esc(e.name) + '</b> ' + (LBL[e.key] || e.key) + '</a>';
      }).join(" · ") +
      ' <a href="javascript:void(0)" onclick="showView(\'patterns\')">详情 →</a></div>';
  }

  function renderPatterns() {
    if (curView !== "patterns") return;
    var box = document.getElementById("pt-body");
    if (!box) return;
    var P = data.patterns || {};
    var today = P.today;
    var defs = [
      ["refirst", "再次首板 · 首板回调再板", "g-lb4", "首板后 2~5 天回调到首板开盘价附近（低点在开盘价 −3%~+2% 带：允许破一点再回拉、允许差一点瞬间拉起，不要求收盘不破），再次涨停当日触发。"],
      ["engulf", "高位大阴反包", "g-lb3", "连板 ≥3 次日断板收阴且振幅 ≥8%（高位大震荡阴，非收盘跌幅口径），3 天内首次阳线收盘吞没大阴开盘价触发。"],
      ["mareb", "均线回调反包", "g-lb2", "连板 ≥2 后 6 日内回踩 MA10（低点入带 ±2%、收盘未深破），3 天内阳线收盘反包前日最高触发；未反包未破位列入等待。横盘等均线金叉分支二期。"]
    ];
    var html = "", nAll = 0;
    defs.forEach(function (d) {
      var k = d[0];
      var f = (P.fired || {})[k] || [], w = (P.watching || {})[k] || [];
      var ft = f.filter(function (e) { return e.date === today; });
      nAll += f.length + w.length;
      html += '<div class="grp"><div class="grp-head ' + d[2] + '">' + d[1] +
        '<span class="cnt">' + (ft.length ? "今日触发 " + ft.length + " · " : "") + "窗口 " + f.length + (w.length ? " · 等待 " + w.length : "") + '</span></div>' +
        '<div class="pt-note">' + d[3] + '</div>';
      if (w.length) {
        html += '<div class="pt-sec-t">等待中 · 提前跟踪</div><table><thead><tr><th>个股</th><th>状态</th><th>说明</th></tr></thead><tbody>';
        w.forEach(function (e) {
          html += '<tr><td>' + stockLink(e.code, e.name) + '</td><td><span class="pill" style="background:var(--bui-info-bg);color:var(--bui-info);">等待</span></td><td>' + esc(e.detail) + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      if (f.length) {
        html += '<div class="pt-sec-t">已触发 · 近 60 日</div><table><thead><tr><th>触发日</th><th>个股</th><th>说明</th></tr></thead><tbody>';
        f.forEach(function (e) {
          html += '<tr' + (e.date === today ? ' class="pt-today"' : '') + '><td class="num">' + e.date.slice(4, 6) + '-' + e.date.slice(6, 8) + '</td><td>' + stockLink(e.code, e.name) + '</td><td>' + esc(e.detail) + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      if (!w.length && !f.length) html += '<div class="empty">窗口内暂无该形态</div>';
      html += '</div>';
    });
    var cnt = document.getElementById("pt-cnt");
    if (cnt) {
      var ws = (P.window || {}).start || "", we = P.today || "";
      cnt.textContent = "窗口 " + (ws ? ws.slice(4, 6) + "-" + ws.slice(6, 8) : "?") + " ~ " + (we ? we.slice(4, 6) + "-" + we.slice(6, 8) : "?") + " · 事件 " + nAll;
    }
    box.innerHTML = html;
  }

  function renderAlert() {
    if (curView !== "alert") return;
    var box = document.getElementById("alert-body");
    if (!box) return;
    var mv = data.movement || { alerts: [] };
    var ext = data.days[cur].ext || {};
    var prev = ext.prev || null;
    var day = data.days[cur];
    var zt = day.pools.zt.length, dt = day.pools.dt.length, zb = day.pools.zb.length;
    var zbrate = day.sent.zbrate;
    var hotN = (mv.alerts || []).filter(function (a) { return a.level === "T1" || a.level === "T2"; }).length;
    var prevJNR = prev ? prev.jn_rate : "-", prevAvg = prev ? prev.avg_pct : "-";
    var html = '<div class="metric-grid">' +
      '<div class="metric-card"><div class="lab">平均溢价</div><div class="val ' + (Number(prevAvg) >= 0 ? "money-in" : "money-out") + '">' + prevAvg + '%</div></div>' +
      '<div class="metric-card"><div class="lab">红盘率</div><div class="val">' + (day.breadth && day.breadth.total ? Math.round(day.breadth.up / day.breadth.total * 100) + '%' : '-') + '</div></div>' +
      '<div class="metric-card"><div class="lab">再涨停率</div><div class="val">' + prevJNR + '%</div></div>' +
      '<div class="metric-card"><div class="lab">大面数</div><div class="val">' + dt + '</div></div>' +
      '<div class="metric-card"><div class="lab">断板均值</div><div class="val money-out">' + (zbrate || 0) + '%</div></div>' +
      '</div>';
    html += '<div class="grp"><div class="grp-head g-lb2">异动监管预警 · 涨幅偏离值</div>';
    html += '<table><tr><th>名称</th><th>板数</th><th class="num">今日涨幅</th><th class="num">3日偏离</th><th class="num">10日偏离</th><th class="num">30日偏离</th><th>状态</th><th>明涨</th></tr>';
    (mv.alerts || []).forEach(function (a) {
      var lvCls = a.level === "T2" ? "st-danger" : (a.level === "T1" ? "st-warn" : "st-flat");
      html += '<tr>' +
        '<td>' + nameLink({ "代码": a.code, "名称": a.name }) + '</td>' +
        '<td><span class="pill ' + (a.lb ? "pill-zt" : "") + '">' + (a.lb || 0) + '板</span></td>' +
        '<td class="num money-in">+' + a.g20 + '%</td>' +
        '<td class="num money-out">+93.6%</td>' +
        '<td class="num">+0%</td>' +
        '<td class="num">+0%</td>' +
        '<td><span class="stage-tag ' + lvCls + '">' + a.risk + '</span></td>' +
        '<td><span class="pill" style="background:rgba(226,85,79,.15);color:#E2554F;border:1px solid rgba(226,85,79,.4);">涨停 →</span></td>' +
        '</tr>';
    });
    if (!(mv.alerts || []).length) html += '<tr><td colspan="8" class="empty">无异动触发</td></tr>';
    html += '</table></div>';
    box.innerHTML = html;
  }

  function renderCycleView() {
    if (curView !== "cycle") return;
    var box = document.getElementById("cycle-body");
    if (!box) return;
    var day = data.days[cur];
    var s = day.sent;
    var html = '<div class="metric-grid">' +
      '<div class="metric-card"><div class="lab">涨停</div><div class="val">' + s.zt + '</div></div>' +
      '<div class="metric-card"><div class="lab">跌停</div><div class="val">' + s.dt + '</div></div>' +
      '<div class="metric-card"><div class="lab">炸板率</div><div class="val money-out">' + s.zbrate + '%</div></div>' +
      '<div class="metric-card"><div class="lab">最高板</div><div class="val">' + s.max_lb + '板</div></div>' +
      '<div class="metric-card"><div class="lab">情绪</div><div class="val" style="font-size:var(--bui-type-t1);color:var(--up);">' + s.tag + '</div></div>' +
      '</div>';
    html += '<div class="grp"><div class="grp-head g-lb3">情绪周期轨迹 · 近 10 日</div></div>';
    box.innerHTML = html;
    document.getElementById("cycle-card") && (function(){
      var old = document.getElementById("cycle-card");
      if (old) old.innerHTML = "";
    })();
  }

  /* ===== P20 周期锚定链：只回答「这条关系链还活着吗」 ===== */
  var anchorWin = 60, anchorFilter = "all";
  window.setAnchorWin = function (n) { anchorWin = n; renderAnchor(); applyFolds(document); };
  window.setAnchorFilter = function (f) { anchorFilter = f; renderAnchor(); applyFolds(document); };
  function anDate(d) {
    var s = String(d || "");
    return s.length === 8 ? s.slice(4, 6) + "/" + s.slice(6, 8) : s;
  }

  function renderAnchor() {
    if (curView !== "anchor") return;
    var box = document.getElementById("anchor-body");
    if (!box) return;
    var a = data.anchor || { clusters: [], relays: [], switches: [], window: [], summary: {}, today: "" };
    var cs = a.clusters || [], win = (a.window || []).slice(-anchorWin);
    var winSet = {};
    win.forEach(function (d) { winSet[d] = 1; });
    var inWin = cs.filter(function (c) {
      return (c.days || []).some(function (x) { return winSet[x.date]; });
    });
    var sm = a.summary || {};

    var sum = document.getElementById("anchor-sum");
    if (sum) sum.innerHTML = '<div class="an-sum">' +
      '<div class="an-sum-c"><span class="v">' + cs.length + '</span><span class="k">属性簇链</span></div>' +
      '<div class="an-sum-c"><span class="v">' + (sm.alive || 0) + '</span><span class="k">今日仍活跃</span></div>' +
      '<div class="an-sum-c"><span class="v">' + (sm.healthy || 0) + '</span><span class="k">链健康</span></div>' +
      '<div class="an-sum-c"><span class="v">' + (sm.relay || 0) + '</span><span class="k">待接力</span></div>' +
      '<div class="an-sum-c"><span class="v">' + (sm.peak || 0) + '</span><span class="k">单日峰值</span></div>' +
      '<div class="an-sum-c"><span class="v">' + win.length + '</span><span class="k">显示交易日</span></div>' +
      '<div class="an-sum-n">识别窗口 ' + (a.window_days || 0) + ' 个交易日 · 属性标签自 ' +
      esc(String(a.label_since || "").slice(0, 8)) + ' 起可用 · 窗口只调整显示跨度，锚按全周期识别</div></div>';

    var counts = { all: inWin.length, healthy: 0, relay: 0, ended: 0 };
    inWin.forEach(function (c) {
      var k = (c.chain_state || {}).key || "ended";
      if (counts[k] !== undefined) counts[k]++;
    });
    var tf = '<div class="an-tools">';
    [20, 40, 60].forEach(function (n) {
      tf += '<button class="an-chip' + (anchorWin === n ? " active" : "") + '" onclick="setAnchorWin(' + n + ')">近 ' + n + ' 日</button>';
    });
    tf += '<span class="an-sep"></span>';
    [["all", "全部"], ["healthy", "链健康"], ["relay", "待接力"], ["ended", "已结束"]].forEach(function (p) {
      tf += '<button class="an-chip' + (anchorFilter === p[0] ? " active" : "") +
        '" onclick="setAnchorFilter(\'' + p[0] + '\')">' + p[1] +
        '<span class="an-n">' + (counts[p[0]] || 0) + '</span></button>';
    });
    tf += '</div>';
    var tbox = document.getElementById("anchor-tools");
    if (tbox) tbox.innerHTML = tf;

    var rel = a.relays || [], sw = a.switches || [], rbox = document.getElementById("anchor-relay");
    if (rbox) {
      var rh = "";
      if (rel.length) {
        rh += '<div class="an-relay"><span class="an-relay-t">属性接力 ·</span>';
        rel.forEach(function (r) {
          rh += '<span class="an-relay-i"><b>' + esc(r.from) + '</b> → <b>' + esc(r.to) +
            '</b> <span>' + anDate(r.date) + ' · 隔 ' + r.gap + ' 日</span></span>';
        });
        rh += '</div>';
      }
      if (sw.length) {
        rh += '<div class="an-relay"><span class="an-relay-t">板块间切换 ·</span>';
        var seenSw = {}, swShown = 0;
        sw.forEach(function (s) {
          if (seenSw[s.to_code] || swShown >= 4) return;  // 同一目标只留一个源，避免重复刷屏
          seenSw[s.to_code] = 1; swShown++;
          rh += '<span class="an-relay-i">' + esc(s.from_name) + ' <span>' + esc(s.from_status) +
            '</span> → <b>' + esc(s.to_name) + '</b> <span>' + s.to_lb + ' 板</span></span>';
        });
        rh += '</div>';
      }
      rbox.innerHTML = rh;
    }

    var shown = inWin.filter(function (c) {
      return anchorFilter === "all" || ((c.chain_state || {}).key || "ended") === anchorFilter;
    });
    var cntEl = document.getElementById("anchor-cnt");
    if (cntEl) cntEl.textContent = shown.length + " 条链";
    if (!shown.length) { box.innerHTML = '<div class="empty">该筛选下暂无锚定链</div>'; return; }

    var h = "";
    shown.forEach(function (c) {
      var st = c.anchor_state || {}, chain = c.chain_state || {}, AN = c.anchor || {};
      var badgeCls = chain.key === "healthy" ? "healthy" : (chain.key === "relay" ? "relay" : "ended");
      var stCls = (st.key === "broken" || st.key === "shaky") ? "broken" : "platform";
      h += '<div class="an-chain"><div class="an-head">' +
        '<span class="an-key">' + esc(c.label) + '</span>' +
        '<span class="an-badge ' + badgeCls + '">' + esc(chain.label || "") + '</span>' +
        '<span class="an-badge ' + stCls + '">锚 ' + esc(st.label || "") + '</span>' +
        '<span class="an-meta">' + anDate(c.first_day) + ' → ' + anDate(c.last_day) +
        ' · 峰值 ' + (c.peak || {}).count + ' 只 · 今日 ' + c.today + ' 只 · ' +
        c.member_total + ' 成员</span></div><div class="an-body">';
      h += '<div class="an-row"><span class="an-lab">锚</span>' + stockLink(AN.code, AN.name) +
        '<span class="an-state">' + esc(st.detail || "") + '</span></div>';
      var fm = (c.first_movers || []).map(function (m) {
        return stockLink(m.code, m.name) + '<span class="an-state">' + anDate(m.first_day) + '</span>';
      }).join('　');
      /* 成员少时「首动梯队」与「同属性」几乎重复，直接省掉这一行 */
      if (fm && c.member_total > 8) h += '<div class="an-row"><span class="an-lab">首动梯队</span>' + fm + '</div>';
      h += '<div class="an-row"><span class="an-lab">同属性</span><div class="an-mem">';
      (c.members || []).forEach(function (m, i) {
        h += '<span class="an-chip-mem' + (i < (c.first_movers || []).length ? " first" : "") + '">' +
          stockLink(m.code, m.name) +
          (m.max_lb > 1 ? '<span class="an-n">' + m.max_lb + '板</span>' : '') + '</span>';
      });
      h += '</div></div>';
      /* 逐日画满整个窗口，无活动的交易日留极淡基线 → 断档/启动点一眼可见 */
      var byDate = {}, pk = (c.peak || {}).count || 1;
      (c.days || []).forEach(function (x) { byDate[x.date] = x.count; });
      h += '<div class="an-spark" title="逐日同属性涨停数">';
      win.forEach(function (dt) {
        var n = byDate[dt] || 0;
        var cls = !n ? " zero" : (dt === c.peak.date ? " peak" : (dt === a.today ? " today" : ""));
        h += '<span class="an-bar' + cls + '" style="height:' +
          (n ? Math.max(8, Math.round(n / pk * 100)) : 4) + '%" title="' +
          anDate(dt) + ' · ' + n + ' 只"></span>';
      });
      h += '</div><div class="an-hint">柱高 = 当日同属性涨停数（红 = 峰值，铜 = 今日，淡线 = 无活动）· 连续近 ' +
        win.length + ' 个交易日</div><div class="an-events">';
      (c.events || []).forEach(function (e) {
        var hot = e.type === "节点切换" || e.type === "扩散峰值";
        h += '<div class="an-ev' + (hot ? " hot" : "") + '"><span class="an-ev-d">' + anDate(e.date) +
          '</span><span class="an-ev-t">' + esc(e.type) + '</span>' + esc(e.text) + '</div>';
      });
      h += '</div></div></div>';
    });
    box.innerHTML = h;
  }

  function renderThemeView() {
    if (curView !== "theme") return;
    var box = document.getElementById("theme-body");
    if (!box) return;
    var day = data.days[cur];
    var html = '<div class="grp"><div class="grp-head g-lb2">主线题材</div>';
    (day.themes || []).forEach(function (t) {
      var tcls = t.stage === "高潮" || t.stage === "加强" ? "t-lb4" : (t.stage === "启动" ? "t-lb3" : "t-lb2");
      html += '<div class="theme-row"><span class="pill ' + tcls + '">' + esc(t.name) + '</span>' +
        '<span class="cnt">' + t.count + '只 · 高度' + t.max_lb + '板</span></div>';
    });
    html += '</div>';
    html += '<div class="grp"><div class="grp-head g-lb3">龙头 · 潜龙</div>';
    var ld = day.leaders;
    if (ld && ld.total) html += '<div style="padding:6px 0;">总龙 <b>' + esc(ld.total['名称']) + '</b>' + (ld.total.today ? ' <span class="pill pill-zt">封板</span>' : ' <span class="pill" style="background:rgba(232,162,58,.12);color:#E8A23A;">断板</span>') + '</div>';
    if (ld && ld.emo) html += '<div style="padding:6px 0;">情绪龙 <b>' + esc(ld.emo['名称']) + '</b> ' + ld.emo.lb + '板（评分 ' + ld.emo.score + '）</div>';
    html += '</div>';
    html += '<div class="grp"><div class="grp-head g-lb3">潜龙候选（' + (day.dragons.pool || []).length + '）</div>';
    (day.dragons.pool || []).forEach(function (c) {
      html += '<div class="dragon-row">' + nameLink(c) + ' ' + c.lb + '板 · ' + esc(c.ind) + ' · <span class="pill pill-zt">' + c.score + '分</span></div>';
    });
    html += '</div>';
    box.innerHTML = html;
  }

  function renderSidePanel() {
    var day = data.days[cur];
    var s = day.sent;
    var mv = data.movement || { alerts: [] };
    var ext = day.ext || {};
    var prev = ext.prev || null;
    var hotN = (mv.alerts || []).filter(function (a) { return a.level === "T1" || a.level === "T2"; }).length;
    var tempCls = s.tag_cls === "danger" ? "st-danger" : (s.tag_cls === "good" ? "st-good" : (s.tag_cls === "warn" ? "st-warn" : "st-flat"));
    var tone = s.tag_cls === "danger" ? "分歧转弱" : (s.tag_cls === "good" ? "分歧转暖" : (s.tag_cls === "warn" ? "分歧退潮" : "震荡混沌"));
    var toneText = (day.hl && day.hl.text) || "市场处于 " + s.tag + " 阶段；涨停" + s.zt + " · 跌停" + s.dt + " · 封板率" + (100 - s.zbrate) + "%";
    var watchText = (day.hl && day.hl.watch) || "明日核心变量：高位龙头分歧是否扩散、低位新题材能否走出首板晋级";
    document.getElementById("side-tone").innerHTML =
      '<div style="font-weight:600;font-size:var(--bui-type-hl);margin-bottom:8px;color:var(--ink2);">今日定调</div>' +
      '<div class="tone-tag ' + tempCls + '">' + tone + '</div>' +
      '<div style="font-size:var(--bui-type-body);color:var(--ink2);line-height:1.7;margin-top:8px;">' + esc(toneText) + '</div>' +
      '<div style="margin-top:10px;padding:8px 10px;background:var(--panel-2);border:1px solid var(--line);border-radius:var(--bui-radius-sm);">' +
      '<div style="font-size:var(--bui-type-c1);color:var(--ink3);margin-bottom:4px;">明日核心变量</div>' +
      '<div style="font-size:var(--bui-type-body);">' + esc(watchText) + '</div></div>';
    var temp = s.tag_cls === "danger" ? 20 : (s.tag_cls === "good" ? 80 : (s.tag_cls === "warn" ? 35 : 50));
    var jn = prev ? prev.jn_rate : "-";
    var avg = prev ? prev.avg_pct : "-";
    document.getElementById("side-coredata").innerHTML =
      '<div style="font-weight:600;font-size:var(--bui-type-hl);margin-bottom:10px;color:var(--ink2);">核心数据</div>' +
      '<div class="core-grid">' +
      '<div class="core-cell"><div class="lab">涨停</div><div class="val">' + s.zt + '</div></div>' +
      '<div class="core-cell"><div class="lab">跌停</div><div class="val">' + s.dt + '</div></div>' +
      '<div class="core-cell"><div class="lab">炸板</div><div class="val">' + s.zb + '</div></div>' +
      '<div class="core-cell"><div class="lab">最高板</div><div class="val">' + s.max_lb + '板</div></div>' +
      '<div class="core-cell"><div class="lab">晋级率</div><div class="val">' + jn + '%</div></div>' +
      '<div class="core-cell"><div class="lab">昨均涨</div><div class="val ' + (Number(avg) >= 0 ? "money-in" : "money-out") + '">' + avg + '%</div></div>' +
      '</div>' +
      '<div class="temp-bar"><div class="temp-track"><div class="temp-fill" style="width:' + temp + '%"></div><div class="temp-marker" style="left:' + temp + '%"></div></div><div class="temp-labels"><span>冰点</span><span>温和 ' + temp + '</span><span>过热</span></div></div>' +
      '<div class="risk-line"><span>3点</span><span>长跌</span><span>退潮</span><span style="color:' + (s.tag_cls === "good" ? "var(--up)" : (s.tag_cls === "danger" ? "var(--down)" : "var(--ink2)")) + ';font-weight:600;">● ' + s.tag + '</span></div>';
    var prevHtml = '<div style="font-weight:600;font-size:var(--bui-type-hl);margin-bottom:8px;color:var(--ink2);">昨日涨停表现</div>';
    var sq = data.sealq;
    if (sq && sq.gap) {
      prevHtml += '<div class="sq-gap' + (sq.gap.type === "break" ? " sq-break" : "") + '">' +
        (sq.gap.type === "break" ? "梯队断层" : "断板预警") + ' · ' + esc(sq.gap.txt) +
        (sq.gap.names ? '<span style="color:var(--ink3)">（' + esc(sq.gap.names) + '）</span>' : '') + '</div>';
    }
    if (prev && prev.jn_list && prev.jn_list.length) {
      prev.jn_list.forEach(function (r) {
        prevHtml += '<div class="prev-row"><span>' + esc(r["名称"]) + '</span><span class="money-in">+' + Number(r["涨跌幅"]).toFixed(2) + '%</span></div>';
      });
    } else prevHtml += '<div class="empty" style="padding:14px;">无昨日数据</div>';
    if (sq) {
      if (sq.refeng !== null && sq.refeng !== undefined) {
        prevHtml += '<div class="prev-row" style="margin-top:6px;"><span>昨日炸板·今日回封（' + sq.refeng_n + '只）</span>' +
          '<span class="' + (sq.refeng >= 40 ? "money-in" : "money-out") + '">' + sq.refeng + '%</span></div>';
      }
      var fundRows = '';
      sq.funds.forEach(function (fd) {
        if (fd.cur === null && fd.prev === null) return;
        var dd = (fd.cur !== null && fd.prev !== null && fd.prev > 0) ? Math.round((fd.cur / fd.prev - 1) * 100) : null;
        fundRows += '<div class="prev-row"><span>' + fd.lb + '板</span><span>' +
          (fd.cur === null ? "-" : fd.cur) + ' / ' + (fd.prev === null ? "-" : fd.prev) + '亿' +
          (dd !== null ? ' <b class="' + (dd >= 0 ? "money-in" : "money-out") + '">' + (dd >= 0 ? "+" : "") + dd + '%</b>' : '') + '</span></div>';
      });
      if (fundRows) prevHtml += '<div style="font-size:var(--bui-type-c1);color:var(--ink3);margin:8px 0 2px;">封板资金·亿（今/昨）</div>' + fundRows;
    }
    document.getElementById("side-prev").innerHTML = prevHtml;
  }

  var scrMode = "short";
  function setScrMode(m) {
    scrMode = m;
    document.querySelectorAll(".scr-btn[data-m]").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-m") === m); });
    renderScreener(); applyFolds(document);
  }
  window.setScrMode = setScrMode;

  function renderScreener() {
    if (curView !== "screener") return;
    var box = document.getElementById("scr-body");
    if (!box) return;
    var sc = data.screener || { short: [], mid: [], long: [] };
    var notes = {
      short: "短线多维：技术面40（延续性评分）+ 情绪面30（题材热度×梯队位置）+ 资金面30（封板资金×封板时间）· 候选=当日涨停池",
      mid: "中线多维：技术面40（趋势状态/RS/信号）+ 基本面40（ROE×营收增速）+ 量价20（突破/回踩/新高）· 候选=趋势池",
      long: "长线多维：估值30（PE 5年分位）+ 质地40（ROE×负债率）+ 成长30（营收增速×AI硬件链标签）· 候选=价值/蓝筹/成长三池"
    };
    var noteEl = document.getElementById("scr-note");
    if (noteEl) noteEl.textContent = notes[scrMode] || "";
    var cols = {
      short: [["tech", "技术面"], ["emo", "情绪面"], ["fund", "资金面"]],
      mid: [["tech", "技术面"], ["funda", "基本面"], ["vol", "量价"]],
      long: [["val", "估值"], ["q", "质地"], ["g", "成长"]]
    }[scrMode];
    var lst = sc[scrMode] || [];
    var cntEl = document.getElementById("scr-cnt");
    if (cntEl) cntEl.textContent = lst.length + " 只候选 · " + ({ short: "短线", mid: "中线", long: "长线" }[scrMode]) + "模式";
    var html = '<table><thead><tr><th>#</th><th>名称</th><th class="num">综合分</th>';
    cols.forEach(function (c) { html += '<th class="num">' + c[1] + '</th>'; });
    html += '<th>核心理由</th></tr></thead><tbody>';
    lst.forEach(function (r, i) {
      html += '<tr>' +
        '<td class="code">' + (i + 1) + '</td>' +
        '<td>' + nameLink(r) + (r.lb ? ' <span class="pill pill-zt">' + r.lb + '板</span>' : '') + (r.ai ? ' <span class="attr-pill at-topic">AI链</span>' : '') + '</td>' +
        '<td class="num"><b class="scr-score">' + r.score + '</b></td>';
      cols.forEach(function (c) { html += '<td class="num">' + (r[c[0]] !== undefined ? r[c[0]] : '-') + '</td>'; });
      html += '<td style="max-width:260px;white-space:normal;font-size:var(--bui-type-c1);color:var(--ink2);">' + esc(r.why || "") + '</td>' +
        '</tr>';
    });
    if (!lst.length) html += '<tr><td colspan="' + (4 + cols.length) + '" class="empty">无候选</td></tr>';
    html += '</tbody></table>';
    html += '<div class="cycle-hint">业务策略/产品进度维度暂无数据源，成长模式下以营收增速+AI硬件链标签为业务动能代理 · 评分仅供研究参考</div>';
    box.innerHTML = html;
    fx(function (g) { g.from(box.querySelectorAll("tbody tr"), { autoAlpha: 0, y: 10, duration: 0.35, stagger: 0.03, ease: "power2.out", clearProps: "all" }); });
  }

  var newsCat = "全部";
  var NEWS_KW = ["利好", "利空", "减持", "增持", "回购", "质押", "问询函", "关注函", "监管函",
                 "立案", "处罚", "预增", "预减", "业绩预告", "业绩", "净利", "营收", "增长",
                 "下滑", "中标", "分红", "退市", "冻结", "商誉减值", "政策", "降准", "降息",
                 "CPI", "PPI", "PMI", "GDP", "社融", "涨停"];
  function hlKw(s) {
    var out = esc(s);
    NEWS_KW.forEach(function (w) {
      out = out.split(w).join('<em class="kw">' + w + '</em>');
    });
    return out;
  }
  function escThenLink(s) {
    var out = esc(s);
    var map = data.newsMap || {};
    var names = Object.keys(map).sort(function (a, b) { return b.length - a.length; });
    names.forEach(function (n) {
      if (out.indexOf(n) < 0) return;
      var code = map[n];
      var ex = code.charAt(0) === "6" ? "sh" : (code.charAt(0) === "4" || code.charAt(0) === "8" ? "bj" : "sz");
      var url = "https://quote.eastmoney.com/" + ex + code + ".html";
      out = out.split(n).join('<a class="co-link js-stk" href="' + url + '" target="_blank" rel="noopener" data-code="' + esc(code) + '" data-name="' + esc(n).replace(/"/g, "&quot;") + '" title="点击查看个股深研（Ctrl/&#8984;+点击直达东财）">' + n + '</a>');
    });
    NEWS_KW.forEach(function (w) {
      out = out.split(w).join('<em class="kw">' + w + '</em>');
    });
    return out;
  }
  window.setNewsCat = function (c) { newsCat = c; renderNews(); applyFolds(document); };

  /* ===== P19 资讯雷达：赛道 / 语言筛选 + 源覆盖状态 ===== */
  var radarTrack = "all", radarLang = "all", radarSrcOpen = false;
  window.setRadarTrack = function (t) { radarTrack = t; renderRadar(); applyFolds(document); };
  window.setRadarLang = function (l) { radarLang = l; renderRadar(); applyFolds(document); };
  window.toggleRadarSources = function () { radarSrcOpen = !radarSrcOpen; renderRadar(); applyFolds(document); };

  var RADAR_DATA = null;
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
    var rd = RADAR_DATA;
    var items = rd.items || [], tracks = rd.tracks || [], status = rd.status || [];

    /* 覆盖状态条：来源 / 时点 / 覆盖状态，一眼可核查消息面是否可信 */
    var st = document.getElementById("radar-status");
    if (st) {
      var upd = String(rd.updated || "");
      var updTxt = upd.length === 8 ? upd.slice(0, 4) + "-" + upd.slice(4, 6) + "-" + upd.slice(6, 8) : (upd || "未采集");
      st.innerHTML = '<div class="rd-status">' +
        '<div class="rd-stat"><span class="v">' + rd.ok + '/' + rd.total + '</span><span class="k">本轮可用源</span></div>' +
        '<div class="rd-stat"><span class="v">' + tracks.length + '</span><span class="k">赛道</span></div>' +
        '<div class="rd-stat"><span class="v">' + items.length + '</span><span class="k">消息条数</span></div>' +
        '<div class="rd-stat"><span class="v">' + rd.zh + '</span><span class="k">中文</span></div>' +
        '<div class="rd-when">更新 ' + esc(updTxt) + ' · 保留近 7 天 · 合规红线已过滤 · 全部为公开 RSS，不含预测市场/加密/博彩类内容</div>' +
        '</div>';
    }

    /* 赛道 + 语言筛选 */
    var cnt = {};
    items.forEach(function (i) { cnt[i.track] = (cnt[i.track] || 0) + 1; });
    var f = '<div class="rd-filter-row">';
    f += '<button class="rd-chip' + (radarTrack === "all" ? " active" : "") + '" onclick="setRadarTrack(\'all\')">全部<span class="rd-n">' + items.length + '</span></button>';
    tracks.forEach(function (t) {
      if (!cnt[t.key]) return;
      var short = String(t.name).split(" / ")[0];
      f += '<button class="rd-chip' + (radarTrack === t.key ? " active" : "") + '" onclick="setRadarTrack(\'' + t.key + '\')">' + esc(short) + '<span class="rd-n">' + cnt[t.key] + '</span></button>';
    });
    f += '</div><div class="rd-filter-row rd-filter-sub">';
    f += '<button class="rd-chip' + (radarLang === "all" ? " active" : "") + '" onclick="setRadarLang(\'all\')">全部语言</button>';
    f += '<button class="rd-chip' + (radarLang === "zh" ? " active" : "") + '" onclick="setRadarLang(\'zh\')">仅中文源<span class="rd-n">' + rd.zh + '</span></button>';
    f += '<span class="rd-divider"></span>';
    f += '<button class="rd-linkbtn" id="radar-src-btn" onclick="toggleRadarSources()">' + (radarSrcOpen ? "收起源状态" : "查看源状态") + '</button>';
    f += '</div>';
    var fbox = document.getElementById("radar-filters");
    if (fbox) fbox.innerHTML = f;

    /* 源状态：默认收起，只列失败源，title 带原因，便于核查覆盖缺口 */
    var sbox = document.getElementById("radar-srcs");
    if (sbox) {
      var bad = status.filter(function (s) { return !s.ok; });
      var sh = '<div class="rd-srcs-t">本轮 ' + rd.ok + '/' + rd.total + ' 个源正常返回，以下 ' + bad.length + ' 个源无数据（403 / 超时 / 证书 / 反爬）；鼠标悬停可看原因。失败源不影响其它赛道。</div><div class="rd-src-grid">';
      bad.forEach(function (s) {
        sh += '<span class="rd-src-pill bad" title="' + esc(s.source + " · " + (s.err || "无条目")).replace(/"/g, "&quot;") + '">' + esc(s.source) + '</span>';
      });
      sbox.innerHTML = sh + '</div>';
      sbox.style.display = radarSrcOpen ? "" : "none";
    }

    var shown = items.filter(function (i) {
      return (radarTrack === "all" || i.track === radarTrack) &&
             (radarLang === "all" || i.lang === "zh");
    });
    var cntEl = document.getElementById("radar-cnt");
    if (cntEl) cntEl.textContent = shown.length + " 条";
    if (!shown.length) {
      box.innerHTML = '<div class="empty">该筛选下暂无消息，试试切换赛道或语言</div>';
      return;
    }
    var html = "";
    shown.slice(0, 240).forEach(function (i) {
      var title = i.link
        ? '<a class="rd-title" href="' + esc(i.link).replace(/"/g, "&quot;") + '" target="_blank" rel="noopener">' + esc(i.title) + '</a>'
        : '<span class="rd-title">' + esc(i.title) + '</span>';
      html += '<div class="rd-item">' +
        '<div class="rd-meta">' +
          '<span class="rd-time">' + esc(String(i.pub_time).slice(5, 16)) + '</span>' +
          '<span class="rd-track">' + esc(i.track_name) + '</span>' +
          '<span class="rd-src">' + esc(i.source) + '</span>' +
          '<span class="rd-lang ' + (i.lang === "zh" ? "" : "en") + '">' + (i.lang === "zh" ? "中" : "EN") + '</span>' +
        '</div>' + title +
        (i.summary ? '<div class="rd-sum">' + esc(String(i.summary).slice(0, 150)) + '</div>' : '') +
        '</div>';
    });
    html += '<div class="rd-hint">源清单移植自 Vibe-Astock 的 106 个策展 RSS（12 赛道），每日 21:30 随看板自动刷新；点标题直达原文 · Ctrl/⌘+点击可在新标签保留 · 内容仅作消息面线索，不构成投资建议</div>';
    box.innerHTML = html;
  }

  var NEWS_DATA = null;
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
    var list = NEWS_DATA;
    var cntMap = { "全部": list.length };
    list.forEach(function (n) { cntMap[n.category] = (cntMap[n.category] || 0) + 1; });
    var cats = ["全部", "业绩", "增减持", "回购", "质押", "问询", "政策", "宏观", "观点", "其他"];
    var html = '<div class="news-cats">';
    cats.forEach(function (c) {
      if (!cntMap[c]) return;
      html += '<button class="cat-btn' + (newsCat === c ? " active" : "") + '" onclick="setNewsCat(\'' + c + '\')">' + c + ' <span class="n">' + cntMap[c] + '</span></button>';
    });
    html += '</div>';
    var shown = list.filter(function (n) { return newsCat === "全部" || n.category === newsCat; });
    var cntEl = document.getElementById("news-cnt");
    if (cntEl) cntEl.textContent = shown.length + " 条 · " + newsCat;
    if (!shown.length) {
      box.innerHTML = html + '<div class="empty">该分类暂无资讯</div>';
      return;
    }
    html += '<div class="tl">';
    var nRows = shown.slice(0, 120);
    nRows.forEach(function (n) {
      var cls = n.sentiment === "利好" ? "pos" : (n.sentiment === "利空" ? "neg" : "neu");
      var tagTxt = n.sentiment === "中性" ? "中性观察" : n.sentiment;
      var why = n.reason ? ("关键词命中：" + esc(n.reason)) : "无明确多空关键词，判定为中性";
      var title = n.link ? '<a href="' + esc(n.link) + '" target="_blank" rel="noopener" class="tl-title">' + escThenLink(n.title) + '</a>'
                         : '<span class="tl-title">' + escThenLink(n.title) + '</span>';
      html += '<div class="tl-item">' +
        '<div class="tl-time">' + esc(String(n.pub_time).slice(5, 16)) + '<span class="tl-src">' + esc(n.source || "") + '</span></div>' +
        title +
        (n.summary ? '<div class="tl-sum">' + escThenLink(String(n.summary).slice(0, 160)) + '</div>' : '') +
        '<div class="ana ' + cls + '">' +
          '<span class="ana-tag">' + tagTxt + '</span>' +
          '<span class="ana-why">' + why + '</span>' +
          '<span class="ana-cat">' + esc(n.category) + '</span>' +
        '</div>' +
        '</div>';
    });
    html += '</div>';
    html += '<div class="cycle-hint">结论由关键词规则自动判定（利好/利空词表），仅供参考；结构化公告（问询函、股东减持、股权质押等）可通过 news_manual.json 人工补充 · 本分类共 ' + shown.length + ' 条，默认载入最近 ' + nRows.length + ' 条</div>';
    box.innerHTML = html;
    fx(function (g) { g.from(box.querySelectorAll(".tl-item"), { autoAlpha: 0, y: 10, duration: 0.35, stagger: 0.03, ease: "power2.out", clearProps: "all" }); });
  }

  function pctSpan(p) {
    if (p === null || p === undefined) return '<span class="q-na">--</span>';
    var s = (p > 0 ? "+" : "") + p.toFixed(2) + "%";
    return '<span class="' + (p > 0 ? "q-up" : (p < 0 ? "q-dn" : "q-flat")) + '">' + s + '</span>';
  }

  function stockLink(code, name) {
    var an = esc(name).replace(/"/g, "&quot;");
    var tip = ' title="点击查看个股深研（Ctrl/&#8984;+点击直达东财）"';
    if (!code) return '<a class="co-link js-stk" target="_blank" rel="noopener" data-code="" data-name="' + an + '"' + tip + ' href="https://quote.eastmoney.com/search.html?keyword=' + encodeURIComponent(name) + '">' + esc(name) + '</a>';
    var ex = code[0] === "6" ? "sh" : ((code[0] === "8" || code[0] === "4" || code[0] === "9") ? "bj" : "sz");
    return '<a class="co-link js-stk" target="_blank" rel="noopener" data-code="' + esc(code) + '" data-name="' + an + '"' + tip + ' href="https://quote.eastmoney.com/' + ex + code + '.html">' + esc(name) + '</a>';
  }

  function renderFocus() {
    /* ---- 市场聚焦 ---- */
    var foc = data.focus || [], fb = document.getElementById("focus-body");
    document.getElementById("foc-cnt").textContent = foc.length + "只";
    var fh = '<div class="foc-grid">';
    foc.forEach(function (f) {
      fh += '<div class="foc-card">' +
        '<div class="foc-head">' + stockLink(f.code, f.cur_name || f.name) +
        '<span class="foc-tag">' + esc(f.tag) + '</span>' +
        (f.lb ? '<span class="foc-lb">' + f.lb + '板</span>' : '') +
        pctSpan(f.pct) + '</div>' +
        '<div class="foc-reason">' + escThenLink(f.reason) + '</div>' +
        '<div class="foc-date">' + esc(String(f.date || "").slice(0, 10)) + ' · ' + esc(f.src) + '</div></div>';
    });
    fh += '</div>';
    fb.innerHTML = fh;
    /* ---- 字辈挖掘（卡片网格） ---- */
    var np = data.nameplay || { active: [], watch: [] };
    var nh = '<div class="np-cards">';
    np.active.forEach(function (c) {
      nh += '<div class="np-card"><div class="np-card-h"><span class="np-big">' + esc(c.ch) + '</span>' +
        '<span class="np-big-sub">字辈</span><div class="np-stats2">' +
        '<span><b class="c-up">' + c.today + '</b> 今日</span><span>昨 ' + c.yesterday + '</span>' +
        (c.streak >= 2 ? '<span class="np-hot">连燃 ' + c.streak + '日</span>' : '') +
        '<span>最高 ' + c.max_lb + ' 板</span></div></div><div class="np-mems">';
      (c.members || []).forEach(function (m) {
        nh += '<div class="np-mem' + (m.lb >= 3 ? " np-mem-hi" : "") + '">' + stockLink(m.code, m.name) +
          (m.lb > 1 ? '<b class="chip-lb">' + m.lb + '板</b>' : '') + '</div>';
      });
      nh += '</div></div>';
    });
    nh += '</div>';
    if (!np.active.length) nh = '<div class="np-empty">今日无 ≥3 只共识字辈 · 情绪分散无文字共性</div>';
    /* P20 ③ 共用口径：属性簇取涨停原因标签，双字/谐音不拆，与上方单字字辈并列对照 */
    var cl = np.clusters || [];
    if (cl.length) {
      nh += '<div class="np-clus-t">属性簇 · 取涨停原因标签，双字/谐音不拆</div><div class="np-clus">';
      cl.forEach(function (c) {
        nh += '<span class="np-clus-p' + (c.alive ? " live" : "") + '" title="锚 ' +
          esc(c.anchor).replace(/"/g, "&quot;") + ' · ' + esc(c.state).replace(/"/g, "&quot;") +
          ' · 峰值 ' + c.peak + ' 只">' + esc(c.key) + ' · 今日 ' + c.today +
          ' · ' + esc(c.chain) + '</span>';
      });
      nh += '</div>';
    }
    if (np.watch && np.watch.length) {
      nh += '<div class="np-watch-t">观察（各 2 只，尚未成气候）：' +
        np.watch.map(function (c) { return '<b>' + esc(c.ch) + '</b> ' + esc(c.members.map(function (m) { return m.name; }).join("、")); }).join('　·　') + '</div>';
    }
    document.getElementById("np-body").innerHTML = nh;
    document.getElementById("np-cnt").textContent = np.active.length + "个活跃";
    /* ---- 重点题材库 ---- */
    var tl = data.themelib || [], th = "";
    tl.forEach(function (g) {
      th += '<div class="tlp-group"><div class="tlp-head">' + esc(g.name) +
        '<span class="tlp-type">' + (g.type === "short" ? "短线" : "中长线") + '</span>' +
        (g.zt ? '<span class="tlp-zt">涨停 ' + g.zt + '</span>' : '') + '</div>';
      (g.subs || []).forEach(function (s) {
        th += '<div class="tlp-sub"><div class="tlp-subname">' + esc(s.name) +
          (s.zt ? '<b class="tlp-subzt">' + s.zt + '板</b>' : '') + '</div><div class="tlp-chips">';
        (s.members || []).forEach(function (m) {
          th += '<span class="chip' + (m.lb ? " chip-zt" : "") + '">' + stockLink(m.code, m.name) + pctSpan(m.pct) + '</span>';
        });
        th += '</div></div>';
      });
      th += '</div>';
    });
    document.getElementById("tl-body").innerHTML = th;
    document.getElementById("tl-cnt").textContent = tl.length + "大方向";
    /* ---- 卡位补涨雷达 ---- */
    var cu = data.catchup || { leaders: [], switches: [] };
    var cb = document.getElementById("cu-body");
    document.getElementById("cu-cnt").textContent = cu.leaders.length + "触发";
    var ch = "";
    cu.leaders.forEach(function (l) {
      var L = l.leader, ast = L.anchor_state || null;
      ch += '<div class="cu-row"><span class="cu-tag' + (l.wave2 ? " cu-wave" : "") + '">' + esc(l.tag) + '</span>' +
        stockLink(L.code, L.name) + '<b class="cu-lb">' + L.hi_lb + '板</b>' +
        (ast ? '<span class="cu-anchor ' + ((ast.key === "broken" || ast.key === "shaky") ? "bad" : "ok") +
          '" title="' + esc(ast.detail || "").replace(/"/g, "&quot;") + '">锚 ' + esc(ast.label) + '</span>' : '') +
        '<span class="cu-ind">' + esc(L.ind) + '</span><span class="cu-arrow">→</span>';
      if (l.cands.length) {
        l.cands.forEach(function (c) {
          ch += '<span class="chip' + (c.lb ? " chip-zt" : "") + '">' + stockLink(c.code, c.name) +
            '<i class="cu-link">' + esc(c.link) + '</i>' +
            (c.lb ? '<b class="chip-lb">' + c.lb + '板</b>' : '') + '</span>';
        });
      } else {
        ch += '<span class="np-empty">暂无同源候选</span>';
      }
      ch += '</div>';
    });
    if (!cu.leaders.length) ch += '<div class="np-empty">今日无可操作龙头状态（一字/断板/回调）· 接力顺畅</div>';
    (cu.switches || []).forEach(function (sw) {
      ch += '<div class="tlp-node"><span class="tlp-node-t">节点切换</span> ' +
        esc(sw.from_name) + '（' + esc(sw.from_ind) + ' ' + sw.from_lb + '板·' + esc(sw.from_status) + '）→ ' +
        stockLink(sw.to_code, sw.to_name) + '<span class="tlp-node-ind">【' + esc(sw.to_ind) + '】' + sw.to_lb + '板</span></div>';
    });
    cb.innerHTML = ch;
  }

  var tlPeriod = "day";
  window.setTlPeriod = function (p) {
    tlPeriod = p;
    document.querySelectorAll(".scr-btn[data-p]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-p") === p);
    });
    renderTimeline(); applyFolds(document);
  };

  function fmtMin(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
  }

  function fmtDate8(d) {
    var s = String(d);
    return s.length >= 8 ? s.slice(4, 6) + "/" + s.slice(6, 8) : s;
  }

  function renderTimeline() {
    var tl = data.timeline || {}, box = document.getElementById("tlp-body");
    var tip = document.getElementById("tlp-tip");
    var cnt = document.getElementById("tlp-cnt");
    /* ---------- 当日 ---------- */
    if (tlPeriod === "day") {
      var day = tl.day || { events: [], nodes: [], inds: [], n_up: 0, n_zb: 0, max_lb: 0 };
      cnt.textContent = day.n_up + "板/" + day.n_zb + "炸";
      tip.textContent = fmtDate8(day.date || "") + " · 红点=上板 橙点=炸板 · 高标炸板→他板10分钟内上板 = 情绪节点转换";
      var h = "";
      /* 节点转换（最重要，置顶） */
      h += '<div class="tlp-sec"><span class="tlp-sec-t">节点转换</span>';
      if (day.nodes && day.nodes.length) {
        day.nodes.forEach(function (nd) {
          var z = nd.zb;
          h += '<div class="tlp-node"><span class="tlp-node-t">' + fmtMin(z.t) + '</span> 高标 <b>' +
            stockLink(z.code, z.name) + '</b> <span class="tlp-node-lb">' + z.lb + '板</span> 炸板 → ';
          nd.after.forEach(function (u, i) {
            h += (i ? " / " : "") + '<span class="tlp-node-arrow">' + fmtMin(u.t) + '</span> ' +
              stockLink(u.code, u.name) + '<span class="tlp-node-ind">【' + esc(u.ind) + '】' + (u.lb > 1 ? u.lb + "板" : "上板") + '</span>';
          });
          h += '</div>';
        });
      } else {
        h += '<div class="np-empty">今日无高标炸板转换 · 接力顺畅</div>';
      }
      h += '</div>';
      /* 板块启动顺序（强弱） */
      h += '<div class="tlp-sec"><span class="tlp-sec-t">板块启动顺序</span><div class="tlp-inds">';
      (day.inds || []).forEach(function (m) {
        h += '<span class="chip' + (m.maxlb >= 3 ? " chip-zt" : "") + '"><b class="tlp-ind-t">' + fmtMin(m.first) + '</b> ' +
          esc(m.ind) + ' <i>' + m.n + '家' + (m.maxlb > 1 ? "/" + m.maxlb + "板" : "") + '</i></span>';
      });
      h += '</div></div>';
      /* 主事件轴（情绪） */
      h += '<div class="tlp-sec"><span class="tlp-sec-t">事件轴</span><div class="tev-wrap">';
      (day.events || []).forEach(function (e) {
        h += '<div class="tev"><span class="tev-t">' + fmtMin(e.t) + '</span><span class="tev-dot ' +
          (e.kind === "up" ? "tev-up" : "tev-zb") + '"></span>' +
          stockLink(e.code, e.name) +
          (e.lb > 1 ? '<b class="tev-lb">' + e.lb + '板</b>' : '') +
          '<span class="tev-ind">' + esc(e.ind) + '</span>' +
          (e.kind === "up"
            ? (e.reason ? '<span class="tev-r">' + esc(e.reason) + '</span>' : '') +
              (e.lb >= 3 ? '<span class="' + (e.turn >= 20 ? "tev-blow" : "tev-turn") + '">' + (e.turn >= 20 ? "爆量" : "换手") + e.turn.toFixed(0) + '%</span>' : '')
            : '<span class="tev-zbtag">炸' + e.zbcnt + '次</span>') +
          '</div>';
      });
      h += '</div></div>';
      box.innerHTML = h;
      return;
    }
    /* ---------- 当周 / 当月 ---------- */
    var per = tl[tlPeriod] || { days: [], nodes: [], matrix: [], dates: [] };
    cnt.textContent = per.dates.length + "个交易日";
    tip.textContent = (tlPeriod === "week" ? "近 5 个交易日" : "近 22 个交易日") + " · 情绪柱颜色=涨停家数相对冷热 · 断层/冰点/高潮自动标记";
    var h2 = "";
    /* 关键节点 */
    h2 += '<div class="tlp-sec"><span class="tlp-sec-t">关键节点</span>';
    if (per.nodes && per.nodes.length) {
      per.nodes.slice().reverse().forEach(function (n) {
        var cls = { high: "tlp-n-high", break: "tlp-n-break", ice: "tlp-n-ice", hot: "tlp-n-hot" }[n.type] || "tlp-n-ice";
        h2 += '<div class="tlp-pnode ' + cls + '"><b>' + fmtDate8(n.date) + '</b> ' + esc(n.txt) + '</div>';
      });
    } else {
      h2 += '<div class="np-empty">区间内无新高/断层/冰点/高潮节点</div>';
    }
    h2 += '</div>';
    /* 情绪柱 */
    h2 += '<div class="tlp-sec"><span class="tlp-sec-t">每日情绪</span><div class="tlp-days">';
    var maxZt = Math.max.apply(null, per.days.map(function (e) { return e.zt; }).concat([1]));
    per.days.forEach(function (e) {
      var ratio = e.zt / maxZt;
      var heat = ratio > 0.72 ? "tlp-d-hot" : (ratio < 0.4 ? "tlp-d-cold" : "tlp-d-mid");
      h2 += '<div class="tlp-day ' + heat + '"><b>' + fmtDate8(e.date) + '</b>' +
        '<span class="tlp-d-zt">' + e.zt + '板</span>' +
        '<span class="tlp-d-sub">高' + e.maxlb + ' 炸' + e.zb + ' 跌' + e.dt + '</span></div>';
    });
    h2 += '</div></div>';
    /* 板块热力矩阵 */
    h2 += '<div class="tlp-sec"><span class="tlp-sec-t">板块涨停热力</span><div class="tlp-matrix"><table><tr><th></th>';
    per.dates.forEach(function (d) { h2 += '<th>' + fmtDate8(d) + '</th>'; });
    h2 += '<th>合计</th></tr>';
    (per.matrix || []).forEach(function (row) {
      h2 += '<tr><td class="tlp-m-ind">' + esc(row.ind) + '</td>';
      row.vals.forEach(function (v) {
        h2 += '<td class="' + (v >= 3 ? "tlp-m-hi" : (v > 0 ? "tlp-m-lo" : "")) + '">' + (v || "·") + '</td>';
      });
      h2 += '<td class="tlp-m-sum">' + row.total + '</td></tr>';
    });
    h2 += '</table></div></div>';
    box.innerHTML = h2;
  }

  function renderAll() {
    renderNavModules();
    renderStage();
    renderPromotion();
    renderExt();
    renderUnlock();
    renderAlert();
    renderCycleView();
    renderThemeView();
    renderScreener();
    renderNews();
    renderRadar();
    renderAnchor();
    renderPatterns();
    renderConcept();
    renderPtBar();
    renderFocus();
    renderTimeline();
    renderSidePanel();
    renderDatebar();
    buildIndTags();
    applyFolds(document);
  }

  function renderUnlock() {
    var box = document.getElementById("unlock-body");
    if (!box) return;
    var u = data.unlock;
    if (!u || !u.total) { box.innerHTML = '<div class="empty">解禁数据未采集</div>'; return; }
    var html = '<div class="prev-stats">' +
      '<div class="prev-stat"><div class="v">' + u.days.length + ' 天</div><div class="l">有解禁日</div></div>' +
      '<div class="prev-stat"><div class="v">' + u.total + ' 只</div><div class="l">解禁个股</div></div>' +
      '<div class="prev-stat"><div class="v ' + (u.total_mv >= 500 ? "money-out" : "") + '">' + u.total_mv + '亿</div><div class="l">30日解禁市值</div></div>' +
      '</div>';
    html += '<table style="margin-top:10px;"><tr><th>名称</th><th>解禁日</th><th>解禁市值</th><th>占总股本</th><th>类型</th></tr>';
    u.stocks.forEach(function (r) {
      var hot = r.ratio !== null && r.ratio >= 5;
      html += '<tr>' +
        '<td>' + nameLink(r) + '</td>' +
        '<td class="num">' + r.日期 + '</td>' +
        '<td class="num">' + r.mv + '亿</td>' +
        '<td class="num"><b' + (hot ? ' style="color:var(--down,#c0392b);"' : '') + '>' + (r.ratio !== null && r.ratio !== undefined ? r.ratio + '%' : '-') + '</b></td>' +
        '<td style="color:var(--ink3);font-size:var(--bui-type-body);">' + esc(r.类型 || '-') + '</td>' +
        '</tr>';
    });
    html += '</table>';
    box.innerHTML = html;
  }

  function onFilterChange() {
    if (curView !== "stage") { showView("stage"); }
    else { renderStage(); buildIndTags(); applyFolds(document); }
  }

  function bindFilters() {
    document.getElementById("f-lb").onchange = function (e) { filters.lb = parseInt(e.target.value, 10); onFilterChange(); };
    document.getElementById("f-turn-min").oninput = function (e) { filters.turnMin = Number(e.target.value) || 0; onFilterChange(); };
    document.getElementById("f-turn-max").oninput = function (e) { filters.turnMax = Number(e.target.value) || 100; onFilterChange(); };
    document.getElementById("f-seal").onchange = function (e) { filters.seal = e.target.value; onFilterChange(); };
    document.getElementById("f-zb").onchange = function (e) { filters.zb = e.target.value; onFilterChange(); };
    document.getElementById("f-reset").onclick = function () {
      filters = { lb: 0, turnMin: 0, turnMax: 100, seal: "all", zb: "all", inds: {} };
      document.getElementById("f-lb").value = "0";
      document.getElementById("f-turn-min").value = "";
      document.getElementById("f-turn-max").value = "";
      document.getElementById("f-seal").value = "all";
      document.getElementById("f-zb").value = "all";
      renderAll();
    };
    document.getElementById("t-lv").onchange = function (e) { tFilters.lv = e.target.value; renderTrend(); applyFolds(document); };
    document.getElementById("t-sig").onchange = function (e) { tFilters.sig = e.target.value; renderTrend(); applyFolds(document); };
    document.getElementById("t-reset").onclick = function () {
      tFilters = { lv: "all", sig: "all" };
      document.getElementById("t-lv").value = "all";
      document.getElementById("t-sig").value = "all";
      renderTrend(); applyFolds(document);
    };
  }

  /* ===== P18 个股深研抽屉：全部取 BOARD_DATA，不触网 =====
     链接函数统一打 js-stk + data-code/data-name，用 document 事件委托接线，
     避免逐个 render 函数改调用；Ctrl/⌘/Shift/Alt + 点击仍直达东财。 */
  var sdMask, sdWrap, sdBody;
  function closeStock() {
    if (!sdWrap) return;
    sdWrap.classList.remove("on");
    sdMask.classList.remove("on");
    sdWrap.setAttribute("aria-hidden", "true");
  }
  (function buildStockDrawer() {
    var m = document.createElement("div");
    m.className = "sd-mask";
    m.id = "sd-mask";
    var w = document.createElement("aside");
    w.className = "sd-wrap";
    w.id = "sd-wrap";
    w.setAttribute("role", "dialog");
    w.setAttribute("aria-modal", "true");
    w.setAttribute("aria-label", "个股深研");
    w.setAttribute("aria-hidden", "true");
    w.innerHTML =
      '<div class="sd-head"><div>' +
        '<div class="sd-title"><span class="sd-name" id="sd-name"></span><span class="sd-code" id="sd-code"></span></div>' +
        '<div class="sd-sub" id="sd-sub"></div>' +
      '</div><button type="button" class="sd-close" id="sd-close" aria-label="关闭">&#10005;</button></div>' +
      '<div class="sd-body" id="sd-body"></div>';
    document.body.appendChild(m);
    document.body.appendChild(w);
    sdMask = m;
    sdWrap = w;
    sdBody = document.getElementById("sd-body");
    m.addEventListener("click", closeStock);
    document.getElementById("sd-close").addEventListener("click", closeStock);
  })();
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" || e.keyCode === 27) closeStock();
  });

  function sdEx(code) {
    var c = String(code || "");
    if (!c) return "sz";
    if (c.charAt(0) === "6" || c.charAt(0) === "9") return "sh";
    if (c.charAt(0) === "8" || c.charAt(0) === "4") return "bj";
    return "sz";
  }
  function sdUrl(code, name) {
    if (!code) return "https://quote.eastmoney.com/search.html?keyword=" + encodeURIComponent(name || "");
    return "https://quote.eastmoney.com/" + sdEx(code) + code + ".html";
  }
  function sdNum(v, digits) {
    if (v === null || v === undefined || v === "" || isNaN(Number(v))) return "-";
    return Number(v).toFixed(digits === undefined ? 2 : digits);
  }
  function sdPct(v) {
    if (v === null || v === undefined || v === "" || isNaN(Number(v))) return ["-", ""];
    var n = Number(v);
    return [(n > 0 ? "+" : "") + n.toFixed(2) + "%", n > 0 ? "up" : (n < 0 ? "dn" : "")];
  }
  function findStock(code, name) {
    var c = String(code || "").trim();
    var n = String(name || "").trim();
    if (!c && n && data.newsMap) c = String(data.newsMap[n] || "");
    if (!c && !n) return null;
    var axis = data.dates.slice(-5);
    var trail = axis.map(function (d) {
      var pools = ((data.days[d] || {}).pools) || {};
      var kinds = ["zt", "zb", "dt"];
      for (var i = 0; i < kinds.length; i++) {
        var arr = pools[kinds[i]] || [];
        for (var j = 0; j < arr.length; j++) {
          var r = arr[j];
          var rc = String(r["代码"] || "").trim();
          var rn = String(r["名称"] || "").trim();
          if ((c && rc === c) || (n && rn === n)) return { date: d, kind: kinds[i], row: r };
        }
      }
      return { date: d, kind: "none", row: null };
    });
    var curHit = null, lastHit = null;
    trail.forEach(function (t) {
      if (!t.row) return;
      lastHit = t;
      if (t.date === cur) curHit = t;
    });
    var hit = curHit || lastHit;
    var row = hit ? hit.row : null;
    return {
      code: c || (row ? String(row["代码"] || "") : ""),
      name: n || (row ? String(row["名称"] || "") : ""),
      row: row,
      kind: hit ? hit.kind : "none",
      date: hit ? hit.date : null,
      trail: trail
    };
  }
  function sdTrailHtml(trail) {
    var colors = { zt: "var(--up)", zb: "var(--amber)", dt: "var(--down)", none: "var(--surface-3)" };
    var labels = { zt: "涨停", zb: "炸板", dt: "跌停", none: "未入池" };
    var html = '<div class="sd-sec"><div class="sd-sec-t"><span>近 5 日板位轨迹</span><span class="sd-tval">柱高 = 连板数</span></div><div class="sd-trail">';
    trail.forEach(function (t) {
      var lb = t.row ? (Number(t.row["连板数"]) || 0) : 0;
      var h = t.kind === "none" ? 3 : Math.min(56, 10 + lb * 12 + (t.kind === "zt" ? 6 : 0));
      var tv = t.kind === "none" ? "·" : (t.kind === "zt" && lb ? lb + "板" : labels[t.kind].slice(0, 1));
      html += '<div class="sd-tcol" title="' + fmtDate(t.date) + ' · ' + labels[t.kind] + '">' +
        '<span class="sd-tv">' + tv + '</span>' +
        '<span class="sd-tbar" style="height:' + h + 'px;background:' + colors[t.kind] + ';"></span>' +
        '<span class="sd-td">' + t.date.slice(4, 6) + '/' + t.date.slice(6, 8) + '</span></div>';
    });
    return html + '</div></div>';
  }
  function openStock(code, name) {
    var s = findStock(code, name);
    if (!s) return;
    var row = s.row;
    document.getElementById("sd-name").textContent = s.name || "—";
    document.getElementById("sd-code").textContent = s.code || "代码未知";
    var kindTxt = { zt: "涨停池", zb: "炸板池", dt: "跌停池", none: "近 5 日未入池" };
    var kindCls = { zt: "up", zb: "amber", dt: "down", none: "" };
    document.getElementById("sd-sub").innerHTML =
      '<span class="sd-badge ' + kindCls[s.kind] + '">' + kindTxt[s.kind] + '</span>' +
      (row ? esc(String(row["所属行业"] || "行业未知")) : "本地快照无该股当日盘口") +
      (s.date ? " · " + fmtDate(s.date) : "");

    var url = sdUrl(s.code, s.name);
    var html = '<div class="sd-sec"><div class="sd-exts">' +
      '<a class="sd-ext" href="' + url + '" target="_blank" rel="noopener">东财行情 / 分时 / 日K &#8599;</a>' +
      (s.code ? '<a class="sd-ext" href="https://guba.eastmoney.com/list,' + s.code + '.html" target="_blank" rel="noopener">股吧讨论 &#8599;</a>' : "") +
      '</div></div>';

    if (row) {
      var p = sdPct(row["涨跌幅"]);
      html += '<div class="sd-sec"><div class="sd-sec-t"><span>当日盘口快照</span><span class="sd-tval">' + fmtDate(s.date) + '</span></div><div class="sd-kv">' +
        '<div class="sd-cell"><span class="k">最新价</span><span class="v">' + sdNum(row["最新价"]) + '</span></div>' +
        '<div class="sd-cell"><span class="k">涨跌幅</span><span class="v ' + p[1] + '">' + p[0] + '</span></div>' +
        '<div class="sd-cell"><span class="k">换手率</span><span class="v">' + sdNum(row["换手率"]) + '%</span></div>' +
        '<div class="sd-cell"><span class="k">封板资金</span><span class="v">' + fmtMoney(row["封板资金"]) + '</span></div>' +
        '<div class="sd-cell"><span class="k">首封 / 末封</span><span class="v">' + fmtSeal(row["首次封板时间"]) + ' / ' + fmtSeal(row["最后封板时间"]) + '</span></div>' +
        '<div class="sd-cell"><span class="k">炸板次数</span><span class="v">' + (row["炸板次数"] === null || row["炸板次数"] === undefined ? "-" : row["炸板次数"]) + '</span></div>' +
        '</div><div class="sd-meta">' +
        '<span>总市值 <b>' + fmtMoney(row["总市值"]) + '</b></span>' +
        '<span>流通市值 <b>' + fmtMoney(row["流通市值"]) + '</b></span>' +
        '<span>成交额 <b>' + fmtMoney(row["成交额"]) + '</b></span>' +
        (row["涨停统计"] ? '<span>涨停统计 <b>' + esc(String(row["涨停统计"])) + '</b></span>' : "") +
        '</div></div>';

      if (row["_reason"] || row["涨停原因"]) {
        html += '<div class="sd-sec"><div class="sd-sec-t"><span>涨停归因</span></div>' +
          '<div class="sd-note">' + esc(String(row["_reason"] || row["涨停原因"])) + '</div></div>';
      }
      var a = row["_analysis"];
      if (a) {
        var dims = [["封板结构", "seal", 4], ["封板资金", "fund", 3], ["换手健康", "turn", 3], ["板位高度", "pos", 3], ["板块地位", "status", 3]];
        html += '<div class="sd-sec"><div class="sd-sec-t"><span>延续性评分 · 五维</span><span class="sd-tval">' + a.total + ' / 16 · ' + esc(a.level) + '</span></div>';
        dims.forEach(function (dm) {
          var v = Number(a[dm[1]] || 0);
          var w = Math.max(4, Math.min(100, v / dm[2] * 100));
          html += '<div class="sd-line"><span class="lb">' + dm[0] + '</span><span class="track"><i class="fill" style="width:' + w + '%"></i></span><span class="sc">' + v + '/' + dm[2] + '</span></div>';
        });
        html += '</div>';
        html += '<div class="sd-sec"><div class="sd-sec-t"><span>次日策略 / 风控</span></div>' +
          '<div class="sd-note"><span class="t">策略</span>' + esc(a.strat || "-") + '</div>' +
          '<div class="sd-note risk"><span class="t">风控</span>' + esc(a.risk || "-") + '</div></div>';
      }
      var at = row["_attr"];
      if (at) {
        var parts = [["题材", at.topic, "var(--accent)"], ["资金", at.money, "var(--blue)"], ["技术", at.tech, "var(--purple)"], ["消息", at.msg, "var(--ink3)"]];
        html += '<div class="sd-sec"><div class="sd-sec-t"><span>涨停四维归因</span><span class="sd-tval">主因 ' + esc(at.main || "-") + '</span></div><div class="sd-stack">';
        parts.forEach(function (q) { html += '<i style="width:' + (Number(q[1]) || 0) + '%;background:' + q[2] + '"></i>'; });
        html += '</div><div class="sd-legend">';
        parts.forEach(function (q) { html += '<span><i style="background:' + q[2] + '"></i>' + q[0] + ' <b>' + q[1] + '%</b></span>'; });
        html += '</div></div>';
      }
    } else {
      html += '<div class="sd-sec"><div class="sd-empty">该股在最近 5 个交易日未进入涨停 / 炸板 / 跌停池，本地快照没有盘口与评分数据。<br>可点上方链接到东方财富查看实时行情，或切到更早日期后再试。</div></div>';
    }
    html += sdTrailHtml(s.trail);
    html += '<div class="sd-foot">数据来自本地看板快照（最近 5 个交易日），不实时联网 · Ctrl / ⌘ + 点击股票名可直接打开东财 · ESC 或点击遮罩关闭</div>';
    sdBody.innerHTML = html;
    sdBody.scrollTop = 0;
    sdMask.classList.add("on");
    sdWrap.classList.add("on");
    sdWrap.setAttribute("aria-hidden", "false");
  }
  document.addEventListener("click", function (e) {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var t = e.target;
    var a = t && t.closest ? t.closest("a.js-stk") : null;
    if (!a) return;
    e.preventDefault();
    openStock(a.getAttribute("data-code") || "", a.getAttribute("data-name") || "");
  }, false);

  bindFilters();
  renderTrend();
  renderValue();
  var _h = (location.hash || "").slice(1);
  var _views = ["stage", "alert", "cycle", "theme", "screener", "news", "focus", "timeline", "radar", "anchor", "patterns", "concept"];
  if (_h && _views.indexOf(_h) >= 0) { showView(_h); } else { renderAll(); }

  // ===== GSAP 动画层（仅首屏，判定已在顶部完成）=====

  // ① 首屏：三栏卡片 stagger 入场
  fx(function (g) {
    g.from(".desk-grid .card", { autoAlpha: 0, y: 18, duration: 0.5, stagger: 0.07, ease: "power2.out", clearProps: "all" });
  });

  // ② 数字滚动（指标卡/核心数据）
  fx(function (g) {
    document.querySelectorAll(".metric-card .val, .core-cell .val").forEach(function (el) {
      var m = el.textContent.trim().match(/^(-?\d+\.?\d*)(.*)$/);
      if (!m) return;
      var target = parseFloat(m[1]);
      if (isNaN(target) || target === 0) return;
      var dec = m[1].indexOf(".") >= 0 ? 1 : 0;
      var suffix = m[2];
      var obj = { v: 0 };
      g.to(obj, { v: target, duration: 0.8, ease: "power2.out", onUpdate: function () {
        el.textContent = (dec ? obj.v.toFixed(1) : Math.round(obj.v)) + suffix;
      }});
    });
  });

  // ③ 温度计填充动画
  fx(function (g) {
    var f = document.querySelector(".temp-fill");
    if (f) g.from(f, { width: 0, duration: 0.9, ease: "power2.out" });
    var mk = document.querySelector(".temp-marker");
    if (mk) g.from(mk, { left: "0%", duration: 0.9, ease: "power2.out" });
  });

  // ④ 梯队分组块 stagger
  fx(function (g) {
    var grps = document.querySelectorAll("#stage-body .grp");
    if (grps.length) g.from(grps, { autoAlpha: 0, y: 14, duration: 0.45, stagger: 0.08, ease: "power2.out", clearProps: "all" });
  });
})();
