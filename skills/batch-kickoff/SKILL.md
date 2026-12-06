---
name: batch-kickoff
description: "Use only when starting a new reimbursement batch or when the user asks to configure date range, invoice source, and focus scope for a batch. Do not use for single-invoice Q&A or direct file inspection."
---

# 新建批次主动引导与范围执行剧本（Batch Kickoff）

## 适用场景
- 用户刚创建新报销批次，通过 `batch_kickoff` 交互卡片提交了时间段/来源/范围，或以自然语言回复开场白（如「接续上次来」「只看 11 月差旅」「先不扫邮箱，处理我刚传的图」）。
- 或用户说「帮我开始整理新一期报销」但未给出时间段与来源时，可先调用 `run_skill_script(skill="batch-kickoff", script="batch_context.py")`（可选位置参数 `args: ["data/ledger.db"]`）快速获取上次已报销截止日与推荐接续区间，再按需发射 `batch_kickoff` 卡片。

## 执行规范
1. **严格尊重用户选定的来源**：
   - 若用户选择 `mail`（企业邮箱同步）：按选定文件夹调用 `mail_search`；若勾选 `includeInbox`，额外搜索 `INBOX` 防漏归类。
   - 若用户选择 `local`（仅本地上传/图片）：**绝不调用 `mail_search`**，直接等待或解析用户上传的本地票据/图片。
2. **宽搜严滤时间段**：
   - 用户选择的是**业务消费时间段** `[startDate, endDate]`；调用 `mail_search` 时可将 `received_before` 向后宽延 10 天以防跨月补开票漏网，解析后按实际消费/乘车日期核对并调用 `dedup_check` 防重。
3. **费用侧重与项目绑定**：
   - 若指定 `focusCategory`（`travel` / `daily` / `entertainment` / `foreign`），优先筛选对应类型票据；若填写 `projectName`，对应差旅票据默认归入该项目。
4. **配套脚本**：
   - `scripts/batch_context.py`：只读查询本地账本已报销截止日、推荐接续时间段与已保存归类规则摘要。
