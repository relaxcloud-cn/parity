#!/usr/bin/env python3
"""Read-only preflight audit script for the reimbursement-sheets skill.

Checks invoices in the local SQLite ledger before generating print sheets or
submitting approvals, and reports blocking/warning issues as structured JSON.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Preflight audit for reimbursement invoices")
    parser.add_argument("--db", default="data/ledger.db", help="SQLite ledger path")
    parser.add_argument(
        "--batch-id",
        default=os.environ.get("INVOICE_BATCH_ID", ""),
        help="Optional batch/thread ID to filter invoices (defaults to INVOICE_BATCH_ID env)",
    )
    parser.add_argument(
        "--include-all",
        action="store_true",
        help="Audit all invoices across batches even if --batch-id or INVOICE_BATCH_ID is set",
    )
    return parser.parse_args()


def audit_invoice(inv: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    blockers: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    inv_id = str(inv.get("id", ""))
    vendor = str(inv.get("seller_name", ""))
    status = str(inv.get("status", ""))
    category = str(inv.get("category", ""))
    vendor_kind = str(inv.get("vendor_kind", ""))
    amount_cents = int(inv.get("amount_cents") or 0)

    if status in ("pending", "needs_input", "duplicate_suspected"):
        blockers.append(
            {
                "invoiceId": inv_id,
                "vendor": vendor,
                "code": "UNRESOLVED_STATUS",
                "message": f"票据仍处于 {status} 状态，需先确认可报销或排除重复",
            }
        )

    if amount_cents <= 0:
        blockers.append(
            {
                "invoiceId": inv_id,
                "vendor": vendor,
                "code": "INVALID_AMOUNT",
                "message": "金额必须大于 0",
            }
        )

    if category == "needs_review":
        blockers.append(
            {
                "invoiceId": inv_id,
                "vendor": vendor,
                "code": "UNCLASSIFIED",
                "message": "尚未归类（日常 / 差旅 / 业务招待）",
            }
        )

    if vendor_kind == "didi":
        taxi = inv.get("taxi_meta") or {}
        if not taxi.get("itinerary_pdf_path"):
            warnings.append(
                {
                    "invoiceId": inv_id,
                    "vendor": vendor,
                    "code": "MISSING_ITINERARY",
                    "message": "网约车发票缺少配套行程单附件",
                }
            )
        if not taxi.get("origin") or not taxi.get("destination"):
            warnings.append(
                {
                    "invoiceId": inv_id,
                    "vendor": vendor,
                    "code": "MISSING_ROUTE",
                    "message": "网约车明细缺少起终点信息",
                }
            )

    if category == "entertainment":
        ent = inv.get("entertainment_meta") or {}
        if not ent.get("location") or not ent.get("reason"):
            blockers.append(
                {
                    "invoiceId": inv_id,
                    "vendor": vendor,
                    "code": "INCOMPLETE_ENTERTAINMENT_META",
                    "message": "业务招待费缺少招待地点或招待事由",
                }
            )

    if category == "travel" and not inv.get("project_name"):
        warnings.append(
            {
                "invoiceId": inv_id,
                "vendor": vendor,
                "code": "MISSING_TRAVEL_PROJECT",
                "message": "差旅费尚未填写所属项目名称",
            }
        )

    return blockers, warnings


def main() -> int:
    args = parse_args()
    batch_id = "" if args.include_all else args.batch_id.strip()

    if not os.path.isfile(args.db):
        print(
            json.dumps(
                {
                    "ok": True,
                    "readyToExport": False,
                    "batchId": batch_id or None,
                    "totalInvoices": 0,
                    "confirmedCount": 0,
                    "confirmedTotalCents": 0,
                    "byCategory": {},
                    "blockers": [],
                    "warnings": [{"code": "LEDGER_NOT_FOUND", "message": f"未找到账本文件: {args.db}"}],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    conn = sqlite3.connect(args.db)
    try:
        cur = conn.cursor()
        if batch_id:
            cur.execute("SELECT payload_json FROM invoices WHERE batch_id = ?", (batch_id,))
        else:
            cur.execute("SELECT payload_json FROM invoices")
        rows = cur.fetchall()
    finally:
        conn.close()

    blockers: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    by_category: dict[str, dict[str, int]] = {}
    confirmed_count = 0
    confirmed_total_cents = 0

    for (raw_json,) in rows:
        try:
            inv = json.loads(raw_json)
        except json.JSONDecodeError:
            continue
        status = str(inv.get("status", ""))
        if status == "skipped_duplicate":
            continue
        b, w = audit_invoice(inv)
        blockers.extend(b)
        warnings.extend(w)

        if status in ("confirmed", "submitted"):
            confirmed_count += 1
            amt = int(inv.get("amount_cents") or 0)
            confirmed_total_cents += amt
            cat = str(inv.get("category", "needs_review"))
            bucket = by_category.setdefault(cat, {"count": 0, "amountCents": 0})
            bucket["count"] += 1
            bucket["amountCents"] += amt

    report = {
        "ok": True,
        "readyToExport": confirmed_count > 0 and len(blockers) == 0,
        "batchId": batch_id or None,
        "totalInvoices": len(rows),
        "confirmedCount": confirmed_count,
        "confirmedTotalCents": confirmed_total_cents,
        "confirmedTotalYuan": f"{confirmed_total_cents / 100:.2f}",
        "byCategory": by_category,
        "blockers": blockers,
        "warnings": warnings,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
