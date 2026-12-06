---
name: foreign-receipts
description: 国外报销与海外收据（酒店、机票、境外打车、海外 SaaS 水单等无国内税号票据）的核验、实时汇率折算与入账剧本
---

# 国外报销与海外收据处理剧本

## 业务规则
- 海外消费（如境外酒店、Uber/Grab、外航机票、海外会议或软件订阅）通常只有 **Receipt / Invoice 收据或信用卡水单**，**没有国内增值税发票、没有 18 位纳税人识别号，也不区分国内税额**。
- 切勿向用户索要「国内增值税发票」或因为缺少公司税号而阻断入账。
- **严禁口算汇率**：任何外币换算为人民币的操作，必须调用确定性工具 `fx_convert` 完成。

## 标准处理步骤
1. 使用 `inspect_file` 读取收据 PDF / 图片，识别：消费日期（`service_date`）、商户名称（`seller_name`）、原币种及原金额（如 `USD 49.50` / `EUR 120.00` / `JPY 8500`）。
2. 若收据仅显示外币且未提供信用卡人民币实付金额：
   - 先调用 `fx_convert`（传入 `currency`、`amount` 与消费日期 `date`）获取消费当日参考汇率及精确人民币分 `cny_cents`；
   - 再调用 `show_card` 弹出 `fx_confirm` 交互卡片（附带 `vendor`、`serviceDate`、`currency`、`foreignAmount`、`rate`、`rateDate`、`source`、`cnyYuan`、`cnyCents`），让用户一键确认按参考汇率入账，或直接改填信用卡/支付宝实付人民币金额。
3. 收到用户确认后的精确人民币金额（`cnyCents`）再调用 `ledger_upsert` 入账：
   - `vendor_kind` 必须设为 `"foreign_receipt"`（自动豁免国内购方抬头与 18 位税号强校验）；
   - `tax_cents` 留空；
   - `description` 中清晰写明消费明细与汇率审计依据（例如：`境外酒店住宿（USD 49.50 × 7.2450，2026-11-14 = ¥358.63）` 或 `境外酒店住宿（USD 49.50，信用卡实付 ¥361.20）`）。
4. 若无法确定归属项目或分类，调用 `show_card(card_type="classify_confirm")` 发起简洁确认。
