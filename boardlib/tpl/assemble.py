# -*- coding: utf-8 -*-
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
