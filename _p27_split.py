# -*- coding: utf-8 -*-
"""P26-④ 一次性切割脚本：template.py 巨石模板 → boardlib/tpl/ 模块目录。

机械切割保证 byte 级等价：shell.html（HTML 骨架+小脚本）+ styles.css（CSS 全量）
+ app.js（主 IIFE），assemble() 按占位符拼接回完整 TEMPLATE。
切割内置等价断言，切错即中止。"""
import os

import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from boardlib.template import TEMPLATE  # noqa: E402

HERE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "boardlib", "tpl")
os.makedirs(HERE, exist_ok=True)

# ---- 1) styles.css：<style>…</style> 之间 ----
i1 = TEMPLATE.index("<style>") + len("<style>")
i2 = TEMPLATE.index("</style>")
styles = TEMPLATE[i1:i2]
assert "<style>" not in styles and "__DATA__" not in styles

# ---- 2) app.js：主 IIFE script ----
m_anchor = '<script>\n(function () {\n  "use strict";'
assert TEMPLATE.count(m_anchor) == 1, "主 IIFE 锚点不唯一"
ia = TEMPLATE.index(m_anchor) + len("<script>")
ib = TEMPLATE.index("</script>", ia)
app = TEMPLATE[ia:ib]
assert 'window.BOARD_DATA' in app or 'var data = window.BOARD_DATA' in app

# ---- 3) shell.html：其余 + 占位符 ----
shell = TEMPLATE[:i1] + "/*__STYLES__*/" + TEMPLATE[i2:ia] + "/*__APP__*/" + TEMPLATE[ib:]
assert shell.count("/*__STYLES__*/") == 1 and shell.count("/*__APP__*/") == 1
assert shell.count("__DATA__") == 1  # BOARD_DATA 注入占位
assert "<style>" in shell and "</style>" in shell and "<body>" in shell

# ---- 4) 等价断言 ----
rebuilt = shell.replace("/*__STYLES__*/", styles, 1).replace("/*__APP__*/", app, 1)
assert rebuilt == TEMPLATE, "切割不等价！"
print("[OK] 等价断言通过：shell + styles + app 拼回 == 原 TEMPLATE（%d bytes）" % len(TEMPLATE))

# ---- 5) 落盘 ----
for name, content in (("shell.html", shell), ("styles.css", styles), ("app.js", app)):
    fp = os.path.join(HERE, name)
    open(fp, "w", encoding="utf-8", newline="").write(content)
    print("[OK] %s -> %s (%d bytes)" % (name, fp, len(content.encode("utf-8"))))

# ---- 6) assemble.py ----
assemble_src = '''# -*- coding: utf-8 -*-
"""P26-④ 模板拼接器：按占位符组装 shell.html + styles.css + app.js → 完整 TEMPLATE。

顺序与占位符由切割脚本固化（P26-④ 切割时通过 byte 级等价断言），
改动任一源文件后 assemble() 输出自动更新，_gen_board.py 无感知。"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def _read(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return f.read()


def assemble():
    """拼接完整看板模板（与 P26-④ 切割前 TEMPLATE byte 等价）。"""
    return (
        _read("shell.html")
        .replace("/*__STYLES__*/", _read("styles.css"), 1)
        .replace("/*__APP__*/", _read("app.js"), 1)
    )
'''
open(os.path.join(HERE, "assemble.py"), "w", encoding="utf-8", newline="").write(assemble_src)
open(os.path.join(HERE, "__init__.py"), "w", encoding="utf-8", newline="").write("")
print("[OK] assemble.py + __init__.py")

# ---- 7) template.py 薄壳化 ----
TPL_PATH = os.path.join(os.path.dirname(HERE), "template.py")
thin = '''# -*- coding: utf-8 -*-
"""看板 HTML/CSS/JS 模板（P26-④ 拆分：源文件在 boardlib/tpl/，本文件只做拼接转发）。

改样式 → boardlib/tpl/styles.css；改交互 → boardlib/tpl/app.js；
改页面结构 → boardlib/tpl/shell.html。拼接逻辑见 tpl/assemble.py，
产物与 P26-④ 切割前 TEMPLATE byte 等价（tests/test_template_snapshot.py 守护）。"""
from boardlib.tpl.assemble import assemble

TEMPLATE = assemble()
'''
open(TPL_PATH, "w", encoding="utf-8", newline="").write(thin)
print("[OK] template.py 薄壳化")

# ---- 8) 二次验证：薄壳 import 后的 TEMPLATE 仍等价 ----
import importlib
import boardlib.template as T2
importlib.reload(T2)
assert T2.TEMPLATE == TEMPLATE, "薄壳化后 TEMPLATE 不等价！"
print("[OK] 薄壳化后 TEMPLATE byte 等价（%d bytes）" % len(T2.TEMPLATE))
