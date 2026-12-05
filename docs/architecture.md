# 开发设计文档（Architecture & Technical Design）

本文档定义 **Invoice Agent** 的系统架构、Rust Workspace 分层、核心数据模型、插件化连接器设计以及跨平台打印与导出方案。

---

## 一、设计原则

1. **Agent 为核心，确定性为底线（Agent-First, Deterministic Core）**
   - Agent 负责意图理解、工具编排、长尾格式识别、缺失信息追问与异常协同。
   - 金额计算、防重校验、账本写入、贴票单排版、外部审批提交全部封装在 Rust 确定性 Tool 中执行，杜绝大模型算错账或越权提交。
2. **交互卡片化（AG-UI First）**
   - Agent 不向用户倾倒大段纯文本，而是通过 AG-UI 协议输出结构化状态与可点击交互卡片（Human-in-the-Loop），用户点选决策后驱动状态机推进。
3. **外部平台插件化（Connector Abstraction）**
   - 飞书邮箱与飞书审批仅作为 `connector-feishu` 实现接入；核心引擎只依赖 `InvoiceSource` 与 `ApprovalProvider` Trait，支持本地文件夹拖拽及未来扩展其他邮箱/审批系统。
4. **跨平台零重依赖（Linux / macOS / Windows）**
   - SQLite 使用 `rusqlite`（`bundled` 模式），打印版贴票单使用 HTML/CSS 1:1 渲染导出 PDF，不强依赖本机安装 LibreOffice 或系统数据库。

---

## 二、总体架构

```text
┌──────────────────────────────────────────────────────────────────────┐
│               Tauri v2 Desktop GUI (Linux / macOS / Win)             │
│   左侧: AG-UI 卡片流   |   中间: 发票台账与对账   |   右侧: PDF/打印预览 │
└────────────────────────────────┬─────────────────────────────────────┘
                                 │ Tauri IPC / Channel (AG-UI Event Stream)
┌────────────────────────────────▼─────────────────────────────────────┐
│                   crates/agent (Agent Runtime)                       │
│  • LLM 编排循环 (OpenAI-compatible Tool Calling / VLM)                │
│  • AG-UI 事件发射器 (RUN/STEP/STATE/TOOL_CALL/CUSTOM)                 │
│  • HITL 挂起与恢复机制 (等待用户卡片点击结果)                           │
└───────────┬────────────────────┬────────────────────┬────────────────┘
            │                    │                    │
┌───────────▼──────────┐ ┌───────▼────────┐ ┌─────────▼────────────────┐
│ crates/core          │ │ crates/ingest  │ │ crates/export            │
│ • Domain Models      │ │ • 12306 OFD    │ │ • 汇总 Excel (xlsx)      │
│ • SQLite Ledger      │ │ • PDFium/lopdf │ │ • 贴票单 1:1 渲染 (PDF)  │
│ • Dedup Engine       │ │ • 网约车配对    │ │ • 发票 A4 拼版 (1页2张)  │
│ • Classification     │ │ • 短链安全抓取  │ │ • 装订顺序合集 PDF & ZIP │
│ • Connector Traits   │ │ • VLM 兜底解析  │ └──────────────────────────┘
└───────────▲──────────┘ └────────────────┘
            │ 实现 InvoiceSource / ApprovalProvider
┌───────────┴──────────┐
│ crates/connector-*   │  (connector-feishu / 本地目录 / 后续扩展 IMAP 等)
└──────────────────────┘
```

---

## 三、Crate 职责与依赖边界

严格遵循单向依赖原则，禁止循环依赖：

| Crate / App | 职责 | 允许依赖 |
|---|---|---|
| `crates/core` | 领域模型、规则配置、SQLite 持久化、强主键与业务指纹去重、出差时间窗口分类、Connector Trait | 仅第三方基础库（无网络、无 UI） |
| `crates/ingest` | 12306 OFD XML 解析、PDF 文本/图像提取、网约车“发票+行程单”配对、诺诺/百望短链白名单抓取、VLM 兜底 | `core` |
| `crates/connector-feishu` | 实现 `InvoiceSource`（拉取指定邮箱文件夹）与 `ApprovalProvider`（历史审批同步、附件上传、拆行建单） | `core` |
| `crates/export` | 汇总 Excel（含 `=SUM` 公式）、《贴票单据》HTML 1:1 渲染与 `.xlsx` 填充、发票 A4 拼版打印、重命名 ZIP 归档 | `core` |
| `crates/agent` | Agent 状态机、Tool Registry、LLM Client、AG-UI 协议事件定义与卡片挂起恢复 | `core`、`ingest`、`export`、各 `connector-*` |
| `apps/cli` | 无头命令行入口，用于本地回归测试、批量解析验证与 CI 自动化 | `agent` 及各 core crate |
| `apps/desktop` | Tauri v2 桌面壳（`src-tauri`）与 React/TS 前端，**不包含任何业务计算逻辑** | `agent`（通过 Tauri Commands/Channels） |

> 注：`Cargo.toml` 顶层 Workspace 将 `apps/desktop/src-tauri` 设为 `exclude`，确保无图形环境的 Linux 服务器或 CI 也能直接 `cargo test --workspace` 验证全部核心逻辑。

---

## 四、核心引擎设计

### 4.1 多级降级解析管线（`crates/ingest`）
1. **L1 结构化优先**：优先解析 OFD 内嵌税务 XML（`zip` + `quick-xml`），100% 精准零成本。
2. **L2 PDF 文本层**：通过 PDFium / `lopdf` 提取文本层并匹配数电票（20 位发票号）与传统电票（12 位代码 + 8 位号码）规则；对网约车附件按来源/金额/日期自动绑定“发票 PDF + 行程单 PDF”。
3. **L3 视觉大模型兜底**：扫描件、图片票、或 L2 校验失败（如 `不含税金额 + 税额 != 价税合计`）时，将页面渲染为图片调用 VLM 按严格 JSON Schema 提取，并标记低置信度交由 AG-UI 卡片复核。
4. **外链抓取安全护栏**：仅允许抓取 `config/rules.yaml` 中 `allowed_download_domains` 白名单内的域名；短链过期时标记 `NEEDS_MANUAL_FETCH`。

### 4.2 双层防重对账引擎（`crates/core`）
- **数据源**：本地 SQLite 账本 + 外部审批系统同步的历史记录（仅 `APPROVED` 与 `PENDING` 状态计为已占用，`REJECTED` / `CANCELED` 不占用）。
- **L1 强主键匹配（ExactKey）**：20 位全电发票号、传统发票代码+号码、铁路电子客票号。
- **L2 业务指纹匹配（BusinessFingerprint）**：不依赖邮件时间，基于真实业务要素计算 SHA-256 摘要：
  - 铁路：`sha256("rail|" + 乘车日期 + "|" + 车次 + "|" + 出发站 + "|" + 到达站 + "|" + 金额分)`
  - 网约车：`sha256("taxi|" + 行程日期 + "|" + 起点 + "|" + 终点 + "|" + 金额分)`
  - 通用票：`sha256("vat|" + 消费日期 + "|" + 销方名称 + "|" + 金额分)`

### 4.3 规则与出差窗口分类引擎（`crates/core`）
1. 识别命中 `travel_destinations` 关键词的铁路/交通票，将间隔 ≤ 5 天的关联车票聚合为出差时间窗口 `[start_date, end_date]`。
2. 命中餐饮/招待关键词 → `Entertainment`（缺地址/目的时标记 `NeedsInput`，触发 AG-UI 卡片补全）。
3. 落在出差时间窗口内的往返打车、目的地交通、住宿 → 自动归入对应项目的 `Travel`。
4. 命中常驻城市且不在出差窗口内 → `Daily`。
5. 其余低置信度单据 → `NeedsReview`，交由用户点卡片确认。

---

## 五、SQLite 本地账本 Schema 规划

数据文件默认存放在系统应用数据目录（通过 Tauri `app_data_dir()` 解析，跨平台统一）：

- `invoices`：单据主表（`id`, `source_ref`, `vendor_kind`, `invoice_number`, `invoice_code`, `issue_date`, `service_date`, `amount_cents`, `tax_cents`, `seller_name`, `buyer_name`, `buyer_tax_id`, `category`, `project_name`, `status`, `business_fingerprint`, `file_path`, `meta_json`, `approval_instance_id`, `created_at`）。
- `historical_approvals`：同步自外部审批系统的历史单据（`instance_id`, `provider`, `title`, `status`, `submitted_at`, `amount_cents`, `invoice_number`, `business_fingerprint`, `summary`）。
- `sync_cursors`：各连接器的增量同步游标（避免重复拉取历史邮件）。
- `reimbursement_batches`：导出与打印批次记录（批次号、总金额、导出路径、包含单据列表）。
- `agent_sessions`：AG-UI 会话与待决卡片状态持久化（重启应用后可恢复未确认的卡片）。

---

## 六、跨平台打印与导出方案（`crates/export`）

1. **贴票单据双轨输出**：
   - **打印版（主交付）**：内置 1:1 复刻《报销贴票单据模板.xls》三张表的 HTML/CSS 打印模板，使用标准 `@page { size: A4; }` 控制精确页边距、边框、合并单元格与自动分页，在 Tauri WebView 或无头打印引擎中直接输出高保真 A4 PDF。
   - **Excel 留底版**：使用 `rust_xlsxwriter` 输出带真实 `=SUM(...)` 公式的汇总清单 `.xlsx`；按需提供模板 `.xlsx` 导出。
2. **发票 + 行程单智能拼版**：
   - 支持 **A4 1页2张（推荐，省纸易贴票）** 与 **A4 1页1张** 两种排版模式。
   - 网约车发票与对应行程单强制相邻排版，避免打印后人工翻找配对。
3. **装订顺序合成**：
   - 支持输出单一 `print_ready.pdf`：按「第 1 份贴票单 → 紧跟该单对应的发票与行程单 → 第 2 份贴票单 → …」排序，直接送打印机即可按序贴票签字。
