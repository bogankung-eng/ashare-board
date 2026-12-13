# -*- coding: utf-8 -*-
"""看板 HTML/CSS/JS 模板（P26-④ 拆分：源文件在 boardlib/tpl/，本文件只做拼接转发）。

改样式 → boardlib/tpl/styles.css；改交互 → boardlib/tpl/app.js；
改页面结构 → boardlib/tpl/shell.html。拼接逻辑见 tpl/assemble.py。
注意：tpl/ 是唯一模板真源——本文件任何手改都会被 assemble 覆盖。"""
from boardlib.tpl.assemble import assemble

TEMPLATE = assemble()
