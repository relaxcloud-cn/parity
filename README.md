# Parity（对数）

> 原 `invoice-agent` — 基于 **Rust + Tauri v2 + AG-UI** 构建的跨平台（Linux / macOS / Windows）智能发票整理与报销工作台。

项目以 **Agent 为核心驱动**，通过 **AG-UI 交互式卡片** 完成人机协同（点卡片确认，而非堆砌长篇文字），将分散在邮箱或本地文件夹中的各类电子发票自动完成：**采集 → 解析校验 → 历史审批防重对账 → 规则分类 → 贴票单据与拼版打印 PDF 生成 → 外部审批单提交**。

---

## 核心特性

- **Agent 驱动 + AG-UI 卡片交互**：撞库预警、分类归属、招待事由补全、打印预览、提单 Dry-Run 均以结构化可点击卡片呈现。
- **确定性财务底线**：金额统一以整型“分”计算，SQLite 本地账本持久化，所有财务关键操作由 Rust 确定性 Tool 执行，不依赖大模型自由发挥。
- **插件化外部连接器**：通过 `InvoiceSource` 与 `ApprovalProvider` Trait 解耦外部系统（飞书邮箱/审批只是其中一个连接器实现，支持本地拖拽及后续扩展其他邮箱与费控平台）。
- **防补开票重报**：不仅比对发票号强主键，还基于业务要素（如铁路乘车日期 + 车次 + 起终点 + 票价）计算业务指纹，拦截 180 天内补开票等跨期重复报销。
- **跨平台一键打印**：1:1 复刻标准《报销贴票单据》生成高保真打印 PDF（无 LibreOffice 依赖），并支持发票 + 行程单 A4 1页2张拼版，按装订顺序合成为可直接打印的 PDF 包。

---

## 目录结构

```text
invoice-agent/
├── AGENTS.md                          # AI Coding Agent 与开发者协同红线
├── Cargo.toml                         # Rust Workspace 与全局 Clippy/Rust Lints
├── clippy.toml / rustfmt.toml         # Rust 静态检查与格式化配置
├── justfile                           # 统一工程命令（just lint / test / ci / setup-hooks）
├── README.md                          # 项目总览与快速开始
├── .githooks/                         # 本地 Git pre-commit 门禁钩子
├── scripts/                           # 自动化检查脚本（check-size.sh / check-privacy.sh）
├── config/
│   └── rules.example.yaml             # 脱敏配置模板（复制为 rules.yaml 使用）
├── templates/
│   └── 报销贴票单据模板.xls             # 官方贴票单据基准模板
├── docs/
│   ├── architecture.md                # 开发设计文档（架构、Crate 边界、数据模型、打印方案）
│   ├── agent-design.md                # Agent 架构设计（状态机 Loop、CaMeL 隔离、12 Tools、7 Skills）
│   ├── business-workflow.md           # 业务场景使用文档（全流程、模板规则、异常处理）
│   ├── frontend-agui-design.md        # 前端与 AG-UI 交互设计文档（布局、事件流、卡片 Schema）
│   ├── development-guidelines.md      # 开发规范（代码与文件大小规范、安全脱敏红线、构建）
│   ├── testing-guidelines.md          # Google 风格测试规范（测行为、禁垃圾测试、分层与替身）
│   └── LESSONS.md                     # 踩坑沉淀与 Lint 规则进化台账（Rule of Two）
├── crates/
│   ├── core/                          # 领域模型、SQLite 账本、去重引擎、分类规则引擎
│   ├── agent/                         # Agent Runtime、Tool Registry、AG-UI 事件流与卡片协议
│   ├── ingest/                        # 多源解析（12306 OFD/PDF、网约车配对、云端短链、VLM 兜底）
│   ├── connector-feishu/              # 飞书连接器（邮箱拉取 + 历史审批对账 + 提单）
│   └── export/                        # 汇总 Excel、贴票单渲染、A4 拼版打印 PDF、ZIP 打包
└── apps/
    ├── cli/                           # 无头 CLI（核心链路调试与批处理）
    └── desktop/                       # Tauri v2 跨平台桌面端（src-tauri + React/TS + Biome）
```

---

## 文档导航

| 文档 | 内容说明 |
|---|---|
| [开发设计文档](docs/architecture.md) | 总体架构、Crate 职责划分、SQLite 表结构、连接器抽象、跨平台打印引擎 |
| [Agent 与技能设计](docs/agent-design.md) | 状态机 Loop、CaMeL 读写隔离、12 个确定性 Tools、4 张 AG-UI 卡片与 7 个 Skills |
| [业务场景使用文档](docs/business-workflow.md) | 6 步报销闭环、多源发票规则、贴票单据 3 张表规范、装订打印与异常处理 |
| [前端与 AG-UI 设计文档](docs/frontend-agui-design.md) | Tauri v2 三栏工作台、AG-UI 事件协议、5 大核心交互卡片 Schema 与状态机 |
| [开发规范文档](docs/development-guidelines.md) | 代码风格、**文件与函数大小上限**、隐私脱敏与安全红线、跨平台打包 |
| [测试工程规范](docs/testing-guidelines.md) | Google 风格测试原则：测行为不测实现、禁用垃圾测试、测试替身优先级与分层 |
| [经验与 Lint 沉淀台账](docs/LESSONS.md) | Rule of Two 复发必沉淀机制：将踩过的坑升级为类型约束、Lint 规则或回归测试 |
| [Agent 协同指令](AGENTS.md) | 开发者与 AI Coding Agent 的顶层红线与提交前门禁命令 |

---

## 快速开始（开发环境）

1. **复制本地配置**（`config/rules.yaml` 已在 `.gitignore` 中忽略，请勿提交）：
   ```bash
   cp config/rules.example.yaml config/rules.yaml
   ```
2. **安装本地 Git 钩子并运行全量门禁**：
   ```bash
   just setup-hooks
   just ci
   ```
3. **跨平台构建桌面端**：参见 [开发规范文档 - 跨平台构建](docs/development-guidelines.md#六跨平台构建与发版)。
