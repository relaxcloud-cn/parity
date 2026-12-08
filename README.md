<div align="center">

# Parity（对数）

**基于 Rust + Tauri v2 + AG-UI 的本地优先智能发票整理与报销工作台**

*Agent 负责理解与协同 · Rust 守住财务确定性底线 · 卡片交互取代长篇对话*

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Rust-2024%20Edition-orange.svg" alt="Rust 2024" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8.svg" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19" />
  <img src="https://img.shields.io/badge/Protocol-AG--UI-7C3AED.svg" alt="AG-UI" />
  <img src="https://img.shields.io/badge/Privacy-Local--First-10B981.svg" alt="Local-First" />
</p>

**简体中文** | [English](README_EN.md)

<br />

<img src="docs/assets/parity-demo.webp" alt="Parity 真实工作台演示（AG-UI 卡片防重核验 · 贴票单预览 · 审批核对）" width="880" />

</div>

---

## 为什么做 Parity？

每到月底或出差归来，报销往往意味着重复而易错的手工劳动：从邮箱翻找 PDF/OFD 与云端短链、把网约车发票与行程单逐张配对、核对 180 天内有没有因为 12306 补开票而重复报销、再按财务模板贴票、拼版打印、填审批单。

**Parity（对数）** 用「**Agent + 确定性工具 + AG-UI 交互卡片**」重构这一闭环：

- **拒绝大模型幻觉算账**：金额一律采用整型 `i64`（分）计算，去重、抬头校验、汇总、贴票与拼版全部由 Rust 确定性工具执行并落盘本地 SQLite 账本。
- **拒绝冗长聊天刷屏**：撞库预警、分类归属、招待事由补全、贴票预览与提单前 Dry-Run，全部通过结构化 **AG-UI 卡片** 呈现，点选即确认。
- **本地优先与隐私保护**：发票文件、本地账本与个人习惯记忆均保存在本机；外部写操作必须经 Dry-Run 确认卡二次核验。

---

## 核心特性

| 模块 | 能力亮点 |
|---|---|
| **多源发票采集** | 支持飞书邮箱、标准 IMAP 邮箱与本地拖拽；内置 12306 OFD/PDF 解析、网约车发票+行程单自动配对、云端短链抓取（含无头浏览器 SPA 兜底）及多模态视觉（VLM）兜底。 |
| **双层防重对账** | 同时校验「发票号强主键」与「业务要素指纹（如乘车日期 + 车次 + 起终点 + 票价）」，自动比对历史审批记录，精准拦截 180 天内补开票等跨期重报。 |
| **自动核实替票** | 针对国内无票支出（如停车、零星采购、支付截图），严格隔离「正常票 / 无票支出 / 替票池」，严禁误用正常报销票顶替；替票同样执行购方抬头与历史防重校验，支持多票组合冲抵与 AG-UI 卡片确认（默认按原实付金额、可选按票面，保留原消费事由）。 |
| **AG-UI 卡片工作台** | Tauri v2 跨平台桌面端（Linux / macOS / Windows），三栏工作台布局 + Meta Astryx 多主题体系（Apple HIG 经典/石墨/暖沙/鼠尾草 + P5R 艺术主题）。 |
| **高保真一键打印** | 零 LibreOffice 依赖 1:1 渲染标准《报销贴票单据》（差旅/日常/招待三表），支持发票与行程单 A4 1页2张拼版，按装订顺序合成为可直接打印的 PDF 包。 |
| **插件化连接器与技能** | 通过 `InvoiceSource` 与 `ApprovalProvider` Trait 解耦外部系统；内置 10 个领域 Skill 与无头 CLI，可无缝接入自动化脚本或外部 Agent。 |

---

## 系统架构

```mermaid
flowchart LR
    Sources["数据源\n飞书邮箱 / IMAP / 本地文件 / 云端短链"] --> Ingest["crates/ingest\nOFD·PDF·行程单配对·VLM 兜底"]
    Ingest --> Core["crates/core\nSQLite 账本 · 整型分 · 双层防重 · 规则"]
    Core --> Agent["crates/agent\n状态机 Loop · 10 Skills · 确定性 Tools"]
    Agent --> UI["apps/desktop\nTauri v2 · React 19 · AG-UI 卡片"]
    Agent --> CLI["apps/cli\n无头批处理 & 原子子命令"]
    Core --> Export["crates/export\n贴票单据 · A4 拼版 PDF · 汇总 Excel"]
    Agent --> Connectors["crates/connector-*\n飞书审批 Dry-Run · 邮件拉取"]
```

---

## 快速开始

### 直接下载桌面端安装包（推荐）

前往 [GitHub Releases](https://github.com/relaxcloud-cn/parity/releases/latest) 下载对应平台安装包（macOS Apple Silicon `.dmg` / Windows `.exe` `.msi` / Linux `.deb` `.rpm` `.AppImage`），安装后即内置完整本地后端与自动更新能力。

> **macOS 首次打开提示「已损坏，无法打开」？**
> 本项目当前为开源自签名（未购买 Apple Developer ID 公证），浏览器下载的文件会被 macOS 附加隔离属性（`com.apple.quarantine`）。将 `Parity.app` 拖入「应用程序」后，在终端执行以下命令移除隔离属性即可正常打开（如提示权限不足请在前面加 `sudo`）：
> ```bash
> xattr -dr com.apple.quarantine /Applications/Parity.app
> ```
> 也可先点「取消」，再前往 **系统设置 → 隐私与安全性** 底部点击 `Parity.app` 旁的 **「仍要打开」**。

### 从源码构建

#### 环境要求

- **Rust**：1.85+（2024 Edition）
- **Bun**：1.1+（用于前端与桌面端开发）
- **just**：[casey/just](https://github.com/casey/just)（统一工程命令入口）

### 1. 克隆并准备本地脱敏配置

```bash
git clone https://github.com/relaxcloud-cn/parity.git
cd parity

cp .env.example .env
cp config/rules.example.yaml config/rules.yaml
```

> `.env` 与 `config/rules.yaml` 均已加入 `.gitignore`，**切勿提交包含真实姓名、税号或 API 密钥的文件**。

### 2. 安装 Git 门禁并运行全量检查

```bash
just setup-hooks
just ci
```

`just ci` 会依次执行文件体积与行数红线检查、隐私防泄漏扫描、CSS 规范检查、`cargo fmt`、`cargo clippy -D warnings`、前端 TypeScript/Biome 检查以及全量单元测试。

### 3. 启动桌面端或无头 CLI

```bash
# 运行无头 CLI 查看帮助
cargo run -p invoice-cli -- --help

# 启动 Tauri 桌面工作台（开发环境）
cd apps/desktop
bun install
bun run dev
```

更多跨平台打包说明请参考 [开发规范文档](docs/development-guidelines.md)。

---

## 仓库结构

```text
.
├── Cargo.toml                   # Rust Workspace 与全局 Clippy/Lint 红线
├── justfile                     # 统一工程入口（lint / test / ci / setup-hooks）
├── config/rules.example.yaml    # 脱敏配置模板（复制为 rules.yaml 使用）
├── templates/                   # 空白标准报销贴票单据基准模板
├── prompts/                     # Agent 系统提示词
├── skills/                      # 10 个内置领域技能（12306、网约车配对、贴票、防重等）
├── agent-skills/                # 面向外部 Agent 的 invoice-cli 技能包
├── scripts/                     # 自动化门禁脚本（体积、隐私、CSS 规范）
├── crates/
│   ├── core/                    # 领域模型、SQLite 账本、双层去重、规则引擎
│   ├── agent/                   # Agent Runtime、Tool Registry、AG-UI 事件与卡片协议
│   ├── ingest/                  # 多源解析（OFD/PDF/短链/SPA 兜底/VLM）
│   ├── connector-feishu/        # 飞书连接器（邮箱拉取、历史审批对账、Dry-Run 提单）
│   ├── connector-mail/          # 通用 IMAP 邮箱连接器
│   └── export/                  # 汇总 Excel、高保真贴票单、A4 拼版打印 PDF
├── apps/
│   ├── cli/                     # 无头 CLI 与原子批处理子命令
│   └── desktop/                 # Tauri v2 + React 19 + Astryx 跨平台桌面工作台
└── docs/                        # 完整架构、Agent、业务、前端与测试规范文档
```

---

## 文档导航

| 文档 | 内容说明 |
|---|---|
| [架构与 Crate 边界](docs/architecture.md) | 总体架构、Crate 职责、SQLite Schema、连接器抽象与打印引擎 |
| [Agent 与技能设计](docs/agent-design.md) | 状态机 Loop、读写隔离、确定性 Tools、AG-UI 卡片与 Skills |
| [业务闭环与模板规则](docs/business-workflow.md) | 6 步报销闭环、多源发票规则、三表规范、装订打印与异常处理 |
| [前端与 AG-UI 设计](docs/frontend-agui-design.md) | 三栏工作台布局、AG-UI 事件协议、卡片 Schema 与状态机 |
| [开发规范](docs/development-guidelines.md) | 代码风格、文件与函数行数红线、隐私脱敏规则与跨平台打包 |
| [Google 风格测试规范](docs/testing-guidelines.md) | 测行为不测实现、禁用自证测试、测试替身优先级与分层 |
| [经验与防线台账](docs/LESSONS.md) | Rule of Two 沉淀机制：把踩过的坑固化为编译期或 Lint 门禁 |
| [项目演示视频脚本](docs/video-script.md) | 1080p 产品介绍视频的分镜规划、脱敏演示数据与旁白稿 |

---

## 隐私与安全

Parity 面向真实财务票据场景设计，仓库强制执行多层隐私防线：

- **默认忽略敏感数据**：`.env`、`config/rules.yaml`、`data/`、`output/`、`*.db`、`*.pdf`、`*.ofd` 全部在 `.gitignore` 中默认屏蔽。
- **自动隐私门禁**：`just check-privacy`（集成于 pre-commit 钩子与 GitHub Actions CI）自动拦截密钥前缀、真实社会信用代码、本机个人路径与自定义 `.privacy-blocklist` 敏感词。
- **漏洞反馈**：详见 [SECURITY.md](SECURITY.md)。

---

## 参与贡献与开源协议

欢迎通过 Issue 或 Pull Request 参与共建！提交前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，并确保 `just ci` 全部通过。

本项目基于 [MIT License](LICENSE) 开源。
