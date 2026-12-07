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
4. **单据口径与附件交付规范**：
   - **科目命名对齐飞书审批**：贴票单的用途/科目名称必须与公司飞书审批模板中的真实「报销类型」选项保持一致（例如模板中为「技术研发费」则写「技术研发费」，严禁自造「软件订阅费」等模板外名称）。
   - **海外收据同样纳入贴票打印**：已入账且关联了收据或付款截图的海外消费，右侧「贴票单与打印」会自动排版输出原件与补充佐证附件，切勿误报“海外收据无法纳入打印包”。
   - **尊重简写/汇总偏好**：若用户或 `<memory>` 明确要求日常贴票单按类型写简洁名称或汇总金额、不写冗长明细，应按此口径更新票据摘要，并可通过 `memory_save` 提议沉淀为长期报销习惯。
5. **Honest Coverage 交付**：仅在 `preflight_audit.py` 的 `blockers` 清零后调用 `render_print_packet` 生成打印包。
