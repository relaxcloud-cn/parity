---
name: reconcile-and-pack
description: "端到端整理指定时间段的发票：自由检索邮箱、解析校验、历史审批查重、卡片确认、生成贴票单与打印包。"
---

# Reconcile and Pack

1. **宽搜严滤收票**：根据用户指定的业务时间段，调用 `mail_search` 适当放宽邮件检索截止日（防止月底消费次月初开票漏网）；如用户提及可能漏归类，顺手搜索 `INBOX`。
2. **解析与校验**：优先用确定性 OFD XML / PDF 文本提取字段；价税合计、购方税号或行程单不完整时标出具体问题。
3. **强制防重对账**：调用 `dedup_check` 比对历史审批（含 180 天补开票业务指纹）；任何命中项必须发射 `duplicate_alert` 卡片由用户拍板，绝不静默跳过或强行报销。
4. **结合 Memory 归类**：参考用户 Memory 中的项目与城市习惯归类；拿不准或招待费缺地址/目的时，发射 `classify_confirm` 卡片。
5. **Honest Coverage 交付**：确保所有候选票均有明确终态（Confirmed / Skipped）后，发射 `print_packet` 卡片供预览与导出；若用户要求提交外部审批，必须先发 `approval_confirm` 卡片拿到一次性令牌。
