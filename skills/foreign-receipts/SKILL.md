---
name: foreign-receipts
description: "Use when handling overseas receipts, foreign-currency hotel folios, international flights, or overseas SaaS/transport invoices without Chinese VAT tax IDs. Do not use for domestic Chinese VAT invoices."
---

# 国外报销与海外收据处理剧本

## 业务规则
- 海外消费（境外酒店、Uber/Grab、外航机票、海外会议或软件订阅）通常只有 **Receipt / Invoice 收据或信用卡水单**，**没有国内增值税发票与 18 位纳税人识别号**；切勿因此阻断入账。
- 涉及酒店拆项、小费/城市税或信用卡水单与参考汇率优先级时，调用 `load_skill(name="foreign-receipts", reference="fx-and-receipt-rules.md")` 读取 `references/fx-and-receipt-rules.md`。

## 标准处理步骤
1. 使用 `inspect_file`（或结合用户上传图片）识别：消费日期（`service_date`）、商户名称（`seller_name`）、原币种及金额（如 `USD 49.50` / `EUR 120.00`）。
2. 若无信用卡人民币入账金额，调用 `fx_convert` 获取参考汇率折算为人民币分；若金额或汇率存疑，先发 `fx_confirm` 卡片确认，绝不盲猜。
3. 调用 `ledger_upsert` 入账时：`vendor_kind` 必须设为 `"foreign_receipt"`，`tax_cents` 留空，`description` 写明消费明细、原币种金额与折算依据；科目名称应与公司飞书审批模板的「报销类型」（如「技术研发费」）保持一致，避免自造模板外名称。
4. **付款截图佐证关联**：仅有收据的海外订阅/消费通常需附支付宝或信用卡扣款截图；提醒用户补充，收到截图后通过 `ledger_upsert(..., extra_attachments: ["data/uploads/..."])` 关联到对应票据（自动保留原收据不覆盖），同步进入票据清单、贴票打印与飞书审批附件。
