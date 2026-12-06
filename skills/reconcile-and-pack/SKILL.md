---
name: reconcile-and-pack
description: "Use only when the user explicitly requests end-to-end period reconciliation, email syncing, batch deduplication, and print packet generation. Do not use for single-file inspection, local Q&A, or isolated edits."
---

# Reconcile and Pack

> 适用条件：仅当用户明确要求「同步邮箱」「全量对账」「整理某时间段发票」或「打包生成贴票单」时才按本剧本执行；普通提问、单票查看或局部修改无需套用全流程。

1. **宽搜严滤收票与批量提速**：根据用户指定的业务时间段，调用 `mail_search` 适当放宽邮件检索截止日（防止月底消费次月初开票漏网）；如用户提及可能漏归类，顺手搜索 `INBOX`。当待处理邮件或附件 ≥ 3 份时，优先使用 `codemode` 用 `Promise.all` 一次性并发完成读取、抓取短链、解析、查重与入账，仅返回精简摘要。
2. **解析、校验与必须落库**：优先用确定性 OFD XML / PDF 文本提取字段；价税合计、购方税号或行程单不完整时标出具体问题。**解析完毕后必须立即完成 `dedup_check` 查重并将全部候选票据通过 `ledger_upsert` 入账**（切勿解析完只写 Markdown 表格就结束回合）。
3. **强制防重对账（批量合并弹卡确认）**：调用 `dedup_check` 比对历史审批（含 180 天补开票业务指纹）；任何命中项必须调用 `show_card` 发射 `duplicate_alert` 卡片由用户确认，绝不静默跳过、强行报销或只用文字列表代替弹卡。**若有多张疑似重复票，必须合并到 1 张 `duplicate_alert` 卡片的 `items` 数组中一次性交给用户批量勾选确认，严禁逐笔弹卡。**
4. **结合偏好记忆归类（批量合并弹卡确认）**：参考用户已保存的项目与城市归类规则；拿不准、需核对归属项目或招待费缺地址/目的时，必须调用 `show_card` 发射 `classify_confirm` 卡片（外币收据则发射 `fx_confirm` 卡片）。**有多张待归类票时，同样合并到 1 张 `classify_confirm` 卡片的 `items` 数组中一次性确认，严禁输出长篇 Markdown 表格代替卡片。**
5. **Honest Coverage 交付**：确保所有候选票均有明确终态（Confirmed / Skipped）后，发射 `print_packet` 卡片供预览与导出；若用户要求提交外部审批，必须先发 `approval_confirm` 卡片拿到一次性令牌。
