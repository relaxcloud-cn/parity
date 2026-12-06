---
name: reimbursement-sheets
description: "Use when preparing, auditing, or exporting reimbursement print sheets (daily, travel, entertainment) and print packets. Do not use for single-invoice parsing, email syncing, or general Q&A."
---

# Reimbursement Sheets Specification

## 执行步骤
1. **导出前确定性预检**：调用 `run_skill_script(skill="reimbursement-sheets", script="preflight_audit.py")`（可选参数 `args: ["--batch-id", "<batch_id>"]` 或 `args: ["--include-all"]`）检查当前批次是否存在未决状态、缺行程单、缺招待事由/地点或金额异常。
2. **按需查阅细则**：需要确认三类单据容量、高频退单雷区或标准事由写法时，调用 `load_skill(name="reimbursement-sheets", reference="audit-checklist.md")` 读取 `references/audit-checklist.md`。
3. **核心版式红线**：
   - **日常报销（费用报销单）**：1 页 A4 竖排 3 张单，每张固定 4 行明细（满 4 条换单，满 12 条换页），每张单独立算小计与中文大写。
   - **差旅报销（差旅费报销表）**：每页固定 2 行聚合明细，按项目汇总火车/飞机/市内交通/住宿，并精确填写附单据总张数（网约车含行程单计 2 张）。
   - **招待费报销（招待费申请表）**：1 笔招待事项 1 张表，必填招待地点、招待目的与费用类别。
4. **Honest Coverage 交付**：仅在 `preflight_audit.py` 的 `blockers` 清零后调用 `render_print_packet` 生成打印包。
