---
name: substitute-invoices
description: "Use when the user has domestic expenses without official invoices (payment screenshots, small cash/parking/tool purchases) and wants to reimburse them using substitute invoices (替票). Do not use for overseas receipts that already have receipts/invoices (use foreign-receipts instead)."
requires: substitute_invoices
---

# 无票支出与替票冲抵处理剧本

## 核心原则（硬红线）
1. **严格区分「正常报销票」与「替票」**：
   - `role = "normal"`：本来就要正常报销的发票（如飞书邮箱同步的差旅/加班票、常规上传发票）。**严禁擅自拿正常报销票去顶替无票支出！**
   - `role = "uninvoiced_expense"`：国内无发票的实际支付支出（微信/支付宝付款截图、无票采购/停车/杂费）。它仅作待冲抵登记，**不直接计入**贴票单汇总与审批总额。
   - `role = "substitute"`：用户明确用于顶替无票支出的替票。替票本身**同样必须通过购方抬头/税号校验和历史已报销防重校验**。
2. **海外有收据的不用替票**：境外酒店、海外软件订阅、外航机票等已有 Receipt / Invoice 收据的，直接走 `foreign-receipts` 剧本（`vendor_kind = "foreign_receipt"`），不要进替票流程。
3. **金额与事由口径**：
   - 替票票面总额**允许大于**原实付金额。
   - 报销金额**默认按原实付金额填报**（`amount_mode = "actual_paid"`），用户在确认卡上也可切换为按替票票面填报（`amount_mode = "ticket_face"`）。
   - 报销事由/摘要一律**按原消费事由写**，且对外贴票单与审批备注中**不要出现“替票/冲抵”等字样**。

## 标准引导步骤
1. **登记无票支出**：识别支付凭证或用户口述的消费日期、原消费事由、实付金额（分）、报销分类与项目后，调用 `ledger_upsert` 入账，`role` 设为 `"uninvoiced_expense"`，`status` 设为 `"needs_input"`。
2. **主动引导用户提供替票**：明确告知用户已登记该笔无票支出，并提醒：“接下来上传替票时请勾选输入框里的「作为替票导入」，或在票据清单里把某张票切换为「替票」，这样不会和您本来要报销的正常发票混淆。”
3. **录入替票并校验防重**：当用户上传标记为替票的文件（或明确指定某张票为替票）时，调用 `ledger_upsert` 入账，`role` 设为 `"substitute"`；若命中重复报销，仍须先弹 `duplicate_alert`。
4. **弹出替票配对确认卡**：调用 `show_card(card_type="substitute_match")`，列出原无票支出信息与**仅来自 `role = "substitute"` 替票池**的候选替票，让用户勾选替票、选择报销金额口径（默认按实付 / 可选按票面）并确认报销事由。
5. **确认后确定性绑定**：收到卡片确认动作后，调用 `substitute_pair` 完成绑定，再向用户汇报最终报销金额与事由。
