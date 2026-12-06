#!/usr/bin/env python3
"""Read-only helper script for the batch-kickoff skill.

Inspects the local SQLite ledger to report:
- Total reimbursed records and latest reimbursed service/submitted date
- Recommended next reimbursement date range
- Saved classification memory keys
"""

from __future__ import annotations

import datetime as dt
import json
import os
import sqlite3
import sys


def main() -> int:
    db_path = sys.argv[1] if len(sys.argv) > 1 else "data/ledger.db"
    today = dt.date.today()

    reimbursed_count = 0
    latest_date: str | None = None
    memory_keys: list[str] = []

    if os.path.isfile(db_path):
        conn = sqlite3.connect(db_path)
        try:
            cur = conn.cursor()
            cur.execute("SELECT payload_json FROM invoices WHERE status = 'submitted'")
            submitted_rows = cur.fetchall()
            inv_dates: list[str] = []
            for (raw_json,) in submitted_rows:
                try:
                    obj = json.loads(raw_json)
                    d = obj.get("service_date") or obj.get("issue_date")
                    if isinstance(d, str) and len(d) >= 10:
                        inv_dates.append(d[:10])
                except json.JSONDecodeError:
                    pass

            cur.execute(
                """
                SELECT COUNT(*), MAX(substr(submitted_at, 1, 10))
                FROM historical_approvals
                WHERE UPPER(status) IN ('APPROVED', 'PENDING')
                """
            )
            hist_count, hist_max = cur.fetchone() or (0, None)

            reimbursed_count = max(len(submitted_rows), hist_count or 0)
            if inv_dates:
                latest_date = max(inv_dates)
            elif isinstance(hist_max, str) and len(hist_max) >= 10:
                latest_date = hist_max[:10]

            cur.execute("SELECT key FROM agent_memories ORDER BY updated_at DESC")
            memory_keys = [row[0] for row in cur.fetchall()]
        finally:
            conn.close()

    suggested_start = (today - dt.timedelta(days=30)).isoformat()
    suggested_label = "近 30 天"
    if latest_date:
        try:
            last_dt = dt.date.fromisoformat(latest_date)
            next_dt = last_dt + dt.timedelta(days=1)
            if next_dt <= today:
                suggested_start = next_dt.isoformat()
                suggested_label = f"接续上次（{suggested_start} ~ {today.isoformat()}）"
        except ValueError:
            pass

    payload = {
        "today": today.isoformat(),
        "reimbursedCount": reimbursed_count,
        "lastReimbursedDate": latest_date,
        "suggestedRange": {
            "label": suggested_label,
            "startDate": suggested_start,
            "endDate": today.isoformat(),
        },
        "memoryKeys": memory_keys,
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
