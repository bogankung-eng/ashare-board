# -*- coding: utf-8 -*-
"""P26-④ 模板拼接守护：assemble 一致性 + 结构完整性。

不锁内容 hash（改 CSS/JS 是正常工作流），只守护三类意外损坏：
拼接错序、占位符泄漏、源文件缺失。"""
import os

from boardlib.template import TEMPLATE
from boardlib.tpl import assemble as assemble_mod

TPL_DIR = os.path.dirname(assemble_mod.__file__)


def test_assemble_matches_manual_join():
    manual = (
        assemble_mod._read("shell.html")
        .replace("/*__STYLES__*/", assemble_mod._read("styles.css"), 1)
        .replace("/*__APP__*/", assemble_mod._read("app.js"), 1)
    )
    assert assemble_mod.assemble() == manual


def test_template_structure():
    assert "<style>" in TEMPLATE and "</style>" in TEMPLATE
    assert "__DATA__" in TEMPLATE  # _gen_board.py 注入占位
    assert "window.BOARD_DATA" in TEMPLATE
    assert '"use strict"' in TEMPLATE  # 主 IIFE 完整
    assert "/*__STYLES__*/" not in TEMPLATE and "/*__APP__*/" not in TEMPLATE  # 占位符已全部替换


def test_source_files_exist():
    for name in ("shell.html", "styles.css", "app.js", "assemble.py"):
        assert os.path.isfile(os.path.join(TPL_DIR, name)), name


def test_template_is_thin_shell():
    """P26-④ 实测坑：git rebase 会用远端 auto 提交的巨石版覆盖薄壳（当时产物静默回退）。
    本测试确保 template.py 始终是薄壳，巨石版一出现立即报警。"""
    tpl_py = os.path.join(os.path.dirname(TPL_DIR), "template.py")
    src = open(tpl_py, encoding="utf-8").read()
    assert "from boardlib.tpl.assemble import assemble" in src
    assert len(src) < 2000, "template.py 被巨石覆盖（%d bytes），请重写为薄壳" % len(src)


def test_styles_not_empty_and_css_balanced():
    css = assemble_mod._read("styles.css")
    assert len(css) > 50000
    assert css.count("{") == css.count("}")
