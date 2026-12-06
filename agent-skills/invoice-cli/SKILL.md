---
name: invoice-cli
description: Use the Invoice Agent atomic CLI (`invoice-cli`) to deterministically manage reimbursement batches, parse OFD/PDF/image invoices, run duplicate checks against the local SQLite ledger, search configured mail sources, and render reimbursement print packets as structured JSON.
---

# Invoice CLI — 外部 Agent 原子能力调用指南

本技能用于让外部 Agent（如 Pi、Claude Code、Codex 或自动化脚本）直接调用 `invoice-cli` 的确定性 Rust 工具，**无需消耗额外内置 LLM Token**，也无需启动前端 UI。

> **定位说明**：原子 CLI 用于单点能力复用与无人值守预处理（采票、解析、入账、防重、导出打印包）；涉及真实外部写操作（如提交飞书审批单）受权限门禁保护，必须由用户在桌面端 AG-UI 确认卡中完成终审。

---

## 1. 标准调用范式（渐进式发现，先查 Schema 再调用）

所有 `batch` 与 `tool` 命令均向 `stdout` 输出规范 JSON，非零退出码表示执行失败。

```bash
# 1) 列出所有可用原子工具及权限级别（加 --read-only 仅查看只读工具）
invoice-cli tool list
invoice-cli tool list --read-only

# 2) 按需查看某个工具的完整 JSON Schema（避免猜测参数字段）
invoice-cli tool schema <tool_name>

# 3) 执行原子工具（支持 --args 内联 JSON、--args-file 文件或 --stdin）
invoice-cli tool call <tool_name> \
  [--batch <thread_id>] \
  --args '{"key": "value"}'
```

---

## 2. 批次管理（显式上下文隔离）

写账本或按批次查询时，**务必显式传入 `--batch <thread_id>`**，避免与桌面端其他批次混淆：

```bash
# 查看已有批次列表
invoice-cli batch list

# 创建新批次（与桌面端共享同一个 SQLite 账本，创建后桌面端可直接打开继续处理）
invoice-cli batch create --title "2026年12月差旅报销"
```

---

## 3. 高频场景命令示例

### 场景 A：解析本地发票（OFD / PDF / 扫描件或图片）
```bash
# 零成本解析 OFD 发票或对图片运行本地 RapidOCR
invoice-cli inspect /path/to/invoice.ofd

# 或通过原子工具（支持 PDF 文本提取 + 本地 OCR 兜底 + 购方抬头/税号校验）
invoice-cli tool call inspect_file --args '{"path": "/path/to/invoice.pdf"}'
```

### 场景 B：检索已配置邮箱并提取发票附件
```bash
invoice-cli tool call mail_list_accounts --read-only
invoice-cli tool call mail_search --read-only --args '{"query": "发票", "limit": 20}'
invoice-cli tool call mail_read --read-only --args '{"message_id": "<id>"}'
```

### 场景 C：入账与跨期防重检查
```bash
# 1) 入账到指定批次（金额一律为整型“分”，如 128.00 元 = 12800）
invoice-cli tool call ledger_upsert \
  --batch <thread_id> \
  --args '{
    "amount_cents": 12800,
    "seller_name": "示例铁路客运",
    "description": "出差高铁票",
    "invoice_number": "26120000000000000001",
    "service_date": "2026-12-01"
  }'

# 2) 查询批次台账或执行防重校验
invoice-cli tool call ledger_query --batch <thread_id> --read-only
invoice-cli tool call dedup_check --batch <thread_id> --read-only --args '{
  "amount_cents": 12800,
  "invoice_number": "26120000000000000001",
  "service_date": "2026-12-01"
}'
```

### 场景 D：生成贴票单据与拼版打印包
```bash
invoice-cli tool call render_print_packet \
  --batch <thread_id> \
  --args '{}'
```

---

## 4. 财务安全红线（硬约束）

1. **金额精度**：所有金额参数均以**整型“分”**（`amount_cents: i64`）传递，严禁传浮点数或自行四舍五入。
2. **只读优先**：仅做查询、核验、审计时，始终加上 `--read-only` 标志，从运行时拦截一切本地写入。
3. **禁止绕过人工终审**：`ExternalWrite` 工具（如 `approval_submit`）在 `tool call` 中被硬性拦截。完成预处理与防重后，请向用户汇报批次 ID（`threadId`）、已确认/疑似重复清单与汇总金额，由用户在桌面端确认卡片并提交审批。
4. **复用业务规则**：处理铁路票、网约车行程单配对、外币收据、替票等细分规则时，可通过 `invoice-cli tool call load_skill --read-only --args '{"name": "<skill_name>"}'` 按需读取内置领域规则。
