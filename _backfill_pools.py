# -*- coding: utf-8 -*-
"""补采当日三个股票池（涨停/跌停/炸板）——用于东财接口超时导致池子缺失的补救。
用法: python _backfill_pools.py [YYYYMMDD]
"""
import sys
import json
from datetime import datetime
sys.path.insert(0, r"D:\WorkBuddy_Work\效率工具\ashare_board")
import _collect as C

date_str = sys.argv[1] if len(sys.argv) > 1 else datetime.today().strftime("%Y%m%d")
now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
conn = C.get_conn()

for kind, (_, label) in C.POOLS.items():
    rows, n = C.fetch_pool(kind, date_str)
    if rows is None:
        print(f"[失败] {label} 仍未获取到")
        continue
    conn.executemany(
        "INSERT OR REPLACE INTO pool_daily(date, pool_type, code, name, data_json, collected_at)"
        " VALUES (?,?,?,?,?,?)",
        [(date_str, kind, code, name, json.dumps(item, ensure_ascii=False), now)
         for code, name, item in rows],
    )
    print(f"[OK] {label} 补采 {n} 只")

conn.commit()
cnt = conn.execute(
    "SELECT pool_type, COUNT(*) FROM pool_daily WHERE date=? GROUP BY pool_type",
    (date_str,)).fetchall()
print("当日池子计数:", dict(cnt))
conn.close()
