---
name: reconcile-and-pack
description: "Use only when the user explicitly requests end-to-end period reconciliation, email syncing, batch deduplication, and print packet generation. Do not use for single-file inspection, local Q&A, or isolated edits."
---

# Reconcile and Pack

> 适用条件：仅当用户明确要求「同步邮箱」「全量对账」「整理某时间段发票」或「打包生成贴票单」时才按本剧本执行；普通提问、单票查看或局部修改无需套用全流程。

1. **宽搜严滤收票**：根据用户指定的业务时间段，调用 `mail_search` 适当放宽邮件检索截止日（防止月底消费次月初开票漏网）；如用户提及可能漏归类，顺手搜索 `INBOX`。
2. **解析与校验**：优先用确定性 OFD XML / PDF 文本提取字段；价税合计、购方税号或行程单不完整时标出具体问题。
3. **强制防重对账（批量合并确认）**：调用 `dedup_check` 比对历史审批（含 180 天补开票业务指纹）；任何命中项必须发射 `duplicate_alert` 卡片由用户确认，绝不静默跳过或强行报销。**若有多张疑似重复票，必须合并到 1 张 `duplicate_alert` 卡片的 `items` 数组中一次性交给用户批量勾选确认，严禁逐笔弹卡。**
4. **结合偏好记忆归类（批量合并确认）**：参考用户已保存的项目与城市归类规则；拿不准或招待费缺地址/目的时，发射 `classify_confirm` 卡片。**有多张待归类票时，同样合并到 1 张 `classify_confirm` 卡片的 `items` 数组中一次性确认。**
5. **Honest Coverage 交付**：确保所有候选票均有明确终态（Confirmed / Skipped）后，发射 `print_packet` 卡片供预览与导出；若用户要求提交外部审批，必须先发 `approval_confirm` 卡片拿到一次性令牌。
