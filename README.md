<div align="center">
  <img src="docs/assets/parity-logo.svg" alt="Parity" width="88" />

  <h1>Parity（对数）</h1>
  <p><b>本地优先的智能发票报销工作台</b><br/>把月底的「找票 → 配对 → 防重 → 贴票 → 打印 → 提交」压缩成一格格可点确认的卡片。</p>

  <p>
    <a href="https://github.com/relaxcloud-cn/parity/releases/latest"><img src="https://img.shields.io/github/v/release/relaxcloud-cn/parity?label=Release&color=10B981&sort=semver" alt="Latest Release" /></a>
    <a href="https://github.com/relaxcloud-cn/parity/actions/workflows/ci.yml"><img src="https://github.com/relaxcloud-cn/parity/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981.svg" alt="MIT License" /></a>
    <a href="https://github.com/relaxcloud-cn/parity/stargazers"><img src="https://img.shields.io/github/stars/relaxcloud-cn/parity?style=flat&label=Stars&color=0EA5E9" alt="Stars" /></a>
    <img src="https://img.shields.io/github/downloads/relaxcloud-cn/parity/total?style=flat&label=Downloads&color=F59E0B" alt="Downloads" />
  </p>

  <p>
    <a href="https://github.com/relaxcloud-cn/parity/releases/latest"><img src="https://img.shields.io/badge/%E2%9A%93%20%E4%B8%8B%E8%BD%BD%E6%9C%80%E6%96%B0%E7%89%88-v0.2.1-10B981?style=for-the-badge" alt="Download" /></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/%E2%9A%80%2030%20%E7%A7%92%E4%B8%8A%E6%89%8B-0EA5E9?style=for-the-badge" alt="Quick Start" /></a>
    <a href="#features"><img src="https://img.shields.io/badge/%E2%9C%A8%20%E6%8A%80%E8%83%BD%E5%85%A8%E8%A7%A3-7C3AED?style=for-the-badge" alt="Features" /></a>
    <a href="README_EN.md"><img src="https://img.shields.io/badge/%F0%9F%8C%8D%20English-F59E0B?style=for-the-badge" alt="English" /></a>
  </p>
</div>

---

## 30 秒看懂 Parity

<table>
<tr>
<td width="50%" valign="top"><b>你现在的月底</b><br/><br/>翻邮箱找 PDF/OFD → 云端开票短链一个个点开 → 网约车发票和行程单手动配对 → 担心 12306 补开票重复报 → 按模板贴票 → 拼版打印 → 手填审批单。<br/><br/>3 小时，5 次返工，1 次被财务打回。</td>
<td width="50%" valign="top"><b>用 Parity</b><br/><br/>拖进「待报销票夹」→ 月底一键移入批次 → Agent 用确定性工具核验（防重 / 抬头 / 替票隔离）→ 存疑处弹卡片，你点一下确认 → 生成 1:1 贴票单 + A4 一页两张拼版 PDF → Dry-Run 核对后提交。<br/><br/>30 分钟，零返工，全程可追溯。</td>
</tr>
</table>

**三条不可让步的底线**

1. **算账不交给大模型**：金额全程整型 `i64`（分），去重、抬头校验、汇总、拼版由 Rust 确定性工具执行并落盘本地 SQLite 账本。
2. **写操作不静默发生**：提交审批等外部写操作必须先出 Dry-Run 确认卡，凭一次性令牌执行。
3. **数据不离开本机**：发票原件、账本、报销记忆全部本地存储；只有你主动配置与主动拉取时才出网。

---

## 界面一览

<img src="docs/assets/parity-demo.webp" alt="Parity 三栏工作台：票据列表 · AG-UI 卡片 · 票据操作与打印" width="880" />

<table>
<tr>
<td width="50%" valign="top"><img src="docs/assets/parity-inbox-light.webp" alt="待报销票夹（Apple HIG 晴空经典主题）" /><br/><sub><b>待报销票夹</b>：随手收票，按「正常票 / 替票 / 待补票」分池，月底一键进批次</sub></td>
<td width="50%" valign="top"><img src="docs/assets/parity-inbox-p5r.webp" alt="待报销票夹（P5R 怪盗红黑主题）" /><br/><sub><b>同一页面的 P5R 主题</b>：5 套主题 × 亮暗双模式，卡片全部跟随主题</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/parity-habit-memory.webp" alt="报销记忆" /><br/><sub><b>报销记忆</b>：后台蒸馏常驻城市、项目归属与报销口径，越用越顺手</sub></td>
<td width="50%" valign="top"><img src="docs/assets/parity-mcp-market.webp" alt="MCP 扩展市场" /><br/><sub><b>MCP 扩展能力</b>：填个 Key 就接入地图 / 日历 / 企业知识库</sub></td>
</tr>
</table>

<p align="center"><img src="docs/assets/parity-themes.webp" alt="外观与主题：晴空经典 / 沉稳石墨 / 温润暖纸 / 青瓷松绿 / 怪盗红黑 P5R" width="760" /></p>

---

<a id="features"></a>

## 核心能力

### 收票 · 随手丢进来就行
- **待报销票夹（Inbox）**：PDF / OFD / 图片拖入即收，按「正常票 / 替票 / 待补票」分池，月底一键移入批次。
- **多源采集**：通用 IMAP / POP3 邮箱、飞书邮箱、本地文件夹、云端开票短链（无头浏览器兜底），票据进来先落本地再解析。
- **中国电子发票开箱可用**：12306 OFD/PDF 解析、网约车发票 + 行程单自动配对、本地 OCR 与多模态视觉兜底。

### 核验 · 少问一句，也绝不多算错一分
- **双层防重**：发票号 / 电子客票号强主键 + 业务指纹（乘车日期 + 车次 + 起终点 + 票价）双保险，拦截 180 天内补开票等跨期重报，并自动比对历史审批底库。
- **确定性校验**：购方抬头、税号、金额与日期一致性由 Verifier 判定，命中即拦截并弹卡片。
- **替票池隔离**：正常票 / 无票支出 / 替票三池严格隔离，正常票永不被拿去顶替无票支出；替票同样要过抬头与防重校验，支持多票组合冲抵（默认按原实付金额、可选按票面，保留原消费事由）。

### 记账 · 配一次，之后不用再配
- **报销记忆（Habit Memory）**：Agent 在后台蒸馏你的常驻城市、办公地、项目归属、加班打车与外币口径，形成待审批的记忆建议，你点一下长期生效。
- **海外收据与多币种**：非中文收据 / 信用卡水单按参考汇率折算人民币（内置 16 种常用币种 + 任意 3 位 ISO 码），汇率与折算说明写入账本留痕；没有国内税号不会阻断入账。
- **多模型统一接入**：27 家厂商预设（OpenAI / Anthropic / Gemini / DeepSeek / 通义千问 / 智谱 / Kimi / 豆包 / SiliconFlow / OpenRouter / Ollama / LM Studio / llama.cpp…），OpenAI 兼容协议通吃，Key 只存本机。

### 交付 · 打印即合规
- **1:1 贴票单**：零 LibreOffice 依赖，直接渲染标准《报销贴票单据》（差旅 / 日常 / 招待三表），按费用类型分组汇总。
- **A4 拼版**：发票与行程单一页两张，按装订顺序合成可直接送印的 PDF 包。
- **Dry-Run 提交**：审批单先出核对卡（附件、金额、事由逐项列出），确认后才写入外部系统，并回写单号进账本。

### 生态 · 可以被别的工具驱动
- **MCP 客户端（Streamable HTTP）**：内置 MCP 市场（高德地图 / 百度地图 / 日历与企业知识库）与自定义接入，填个 Key 就能让工作台调用外部工具。
- **25 个原子 CLI 工具 + 10 个领域技能**：`invoice-cli tool list` 可发现全部工具的 JSON Schema，脚本、CI 与外部 Agent 都能直接调用；10 个技能以 Markdown 剧本形式内置在 `skills/`，并随二进制一起嵌入，打包版开箱即用。
- **无头 CLI**：批处理、对账、渲染打印包都能在 CI 里跑。

---

## 和别的方案差在哪

| | 手工 Excel | 直接丢给 ChatGPT / Claude | 传统费控 SaaS | **Parity** |
|---|---|---|---|---|
| 金额精度 | 单元格浮点，月末对不上 | 大模型算账会漂移 | 平台侧计算，规则黑盒 | `i64` 整分 + Rust 确定性工具 |
| 重复报销 | 全靠人眼 | 只提醒，不会拦 | 规则死板 | 强主键 + 业务指纹双层，拦 180 天补开票 |
| 无票支出 | 塞进备注里 | 混进正常票 | 直接拒收 | 正常票 / 替票 / 待补票三池隔离，替票也要过校验 |
| 数据归属 | 表格上云 | 内容上云 | 全部上云 | Local-First，原件与账本只在本机 |
| 外部写操作 | — | 直接执行 | 自动提交 | 必须过 Dry-Run 确认卡 + 一次性令牌 |
| 可扩展性 | 宏与手工 | 提示词 | 封闭 | MCP（Streamable HTTP）+ 25 个原子工具 + 10 个技能 |

---

## FAQ

**Q1. 我的真实发票、税号会被发给大模型或第三方服务器吗？**
默认**不会**。发票原件、SQLite 账本与报销记忆只写本机。联网只发生在这三处，且都需要你主动开启：① 你配置的模型服务商（Agent 需要模型理解你的自然语言指令时）；② 你主动拉取的收件箱 / 云端开票链接；③ 可选的视觉兜底（VLM），仅在本地 OCR 失败且你开启该选项时，才会把票据图片发给你指定的那一个模型服务商。金额计算、防重判定与汇总始终在本地 Rust 工具完成，不经过模型。**想完全离线：用 Ollama / LM Studio 等本地模型即可。**

**Q2. 我们公司不用飞书，能用吗？**
能。飞书只是一条**可选**连接器。开箱可用的还有：通用 IMAP / POP3 邮箱收票、本地文件夹与拖拽导入，以及「仅本地」模式——只做核验、贴票单与打印包，不接任何外部审批系统。飞书的邮箱同步、历史审批对账与 Dry-Run 提单不配置也不影响主流程。

**Q3. 支持海外英文收据和外币报销吗？**
支持。海外酒店、Uber/Grab、外航机票、海外 SaaS 订阅通常只有 receipt 或信用卡水单、没有国内增值税发票与 18 位税号 —— Parity 不会因此阻断入账：按 `vendor_kind=foreign_receipt` 登记，用参考汇率折算人民币（汇率与折算说明写入账本留痕），必要时发汇率确认卡让你确认。

**Q4. 需要账号吗？数据存在哪？**
不需要账号、不需要云端、不需要 Docker。打包版把运行时目录放在系统应用数据目录（macOS `~/Library/Application Support/dev.invoiceagent.desktop/`、Windows `%APPDATA%\dev.invoiceagent.desktop\`、Linux `~/.local/share/dev.invoiceagent.desktop/`），源码运行时使用仓库内 `data/`。删掉这个目录即等于彻底卸载。

**Q5. 能不聊 Agent、只当「贴票单生成器」用吗？**
可以。所有确定性能力都暴露为 CLI 原子工具（`invoice-cli tool list`）：`ledger_upsert`、`dedup_check`、`render_print_packet`、`substitute_pair`、`fx_convert`……可以直接被脚本、CI 或外部 Agent 调用。

---

<a id="quick-start"></a>

## 快速开始

### A. 普通用户：下载 → 配模型 → 收票 → 打印

**① 下载安装包**（内置本地后端与自动更新，无需 Docker、无需云端账号）

| 平台 | 安装包 |
|---|---|
| macOS (Apple Silicon) | `.dmg` |
| Windows (x64) | `.msi` / `.exe` |
| Linux (x64) | `.deb` / `.rpm` / `.AppImage` |

> **macOS 首次打开提示「已损坏，无法打开」？**
> 开源版为自签名（未购买 Apple Developer ID 公证），浏览器下载的文件会被附加隔离属性（`com.apple.quarantine`）。把 `Parity.app` 拖入「应用程序」后执行：
> ```bash
> xattr -dr com.apple.quarantine /Applications/Parity.app
> ```
> 或先点「取消」，再到 **系统设置 → 隐私与安全性** 底部点击 `Parity.app` 旁的 **「仍要打开」**。

**② 配一个大模型（约 30 秒）**
设置 → 大模型配置 → 选厂商 → 填 API Key → 保存。Key 只保存在本机，不进任何账号体系；用 Ollama / LM Studio 可完全离线运行。

**③ 收票 → 核验 → 打印 → 提交**
- 把 PDF / OFD / 截图拖进「待报销票夹」，或在设置里接一个 IMAP 邮箱一键拉取；
- 月底在票夹里勾选 → 「移入批次」，Agent 用确定性工具核验，存疑处弹卡片，你点一下确认；
- 「生成贴票单与打印包」→ 1:1 贴票单 + A4 一页两张拼版 PDF，直接送印；
- 需要提审批时，先看 Dry-Run 核对卡，再确认提交。

### B. 开发者：从源码跑起来

**前置**：Rust 1.85+（2024 Edition）· Bun 1.1+ · [just](https://github.com/casey/just)

```bash
git clone https://github.com/relaxcloud-cn/parity.git
cd parity
cp .env.example .env
cp config/rules.example.yaml config/rules.yaml
```

> `.env` 与 `config/rules.yaml` 已加入 `.gitignore`；**切勿提交真实姓名、税号或 API Key**。

**① 启动本地后端**（桌面端与 Web 界面共用的后端；缺这一步界面只会停在演示模式）

```bash
cargo run -p invoice-cli -- serve --addr 127.0.0.1:1421
```

**② 启动前端工作台**

```bash
cd apps/desktop
bun install
bun run dev          # → http://localhost:1420
```

**③（可选）跑完整桌面壳**

```bash
cargo install tauri-cli --version '^2'
cd apps/desktop/src-tauri && cargo tauri dev
```

**④ 跑门禁**

```bash
just setup-hooks
just ci      # 文件体积 + 隐私扫描 + 零手写 CSS + README 素材链接 + rustfmt + clippy -D warnings + 前端 lint + 全量测试
```

---

## 架构

<details>
<summary><b>展开查看架构图</b></summary>

```mermaid
flowchart LR
    Sources["数据源\nIMAP / POP3 / 飞书邮箱 / 本地文件 / 云端短链"] --> Ingest["crates/ingest\nOFD·PDF·行程单配对·OCR·VLM 兜底"]
    Ingest --> Core["crates/core\nSQLite 账本 · 整型分 · 双层防重 · 规则引擎"]
    Core --> Agent["crates/agent\n状态机 Loop · 10 Skills · 确定性 Tools · MCP"]
    Agent --> UI["apps/desktop\nTauri v2 · React 19 · AG-UI 卡片"]
    Agent --> CLI["apps/cli\n无头批处理 & 25 个原子工具"]
    Core --> Export["crates/export\n贴票单据 · A4 拼版 PDF · 汇总 Excel"]
    Agent --> Connectors["crates/connector-*\n飞书审批 Dry-Run · 通用邮箱"]
```

</details>

## 仓库结构

<details>
<summary><b>展开查看目录树</b></summary>

```text
.
├── Cargo.toml                   # Rust Workspace 与全局 Clippy/Lint 红线
├── justfile                     # 统一工程入口（lint / test / ci / setup-hooks）
├── config/rules.example.yaml    # 脱敏配置模板（复制为 rules.yaml 使用）
├── templates/                   # 空白标准报销贴票单据基准模板
├── prompts/                     # Agent 系统提示词
├── skills/                      # 10 个内置领域技能（12306、网约车配对、贴票、防重等）
├── agent-skills/                # 面向外部 Agent 的 invoice-cli 技能包
├── scripts/                     # 自动化门禁脚本（体积、隐私、CSS 规范、README 素材链接）
├── crates/
│   ├── core/                    # 领域模型、SQLite 账本、双层去重、规则引擎
│   ├── agent/                   # Agent Runtime、Tool Registry、AG-UI 事件与卡片协议、MCP 客户端
│   ├── ingest/                  # 多源解析（OFD/PDF/短链/SPA 兜底/OCR/VLM）
│   ├── connector-feishu/        # 飞书连接器（邮箱拉取、历史审批对账、Dry-Run 提单）
│   ├── connector-mail/          # 通用 IMAP / POP3 邮箱连接器
│   └── export/                  # 汇总 Excel、高保真贴票单、A4 拼版打印 PDF
├── apps/
│   ├── cli/                     # 无头 CLI 与原子批处理子命令
│   └── desktop/                 # Tauri v2 + React 19 + Astryx 跨平台桌面工作台
└── docs/                        # 完整架构、Agent、业务、前端与测试规范文档
```

</details>

## 路线图

| 计划 | 说明 |
|---|---|
| 更多收件箱与费控连接器 | Outlook / Gmail / 钉钉 / 企业微信 / 自建费控系统 |
| 更多票据解析器 | 境外 receipt 版式、酒店 folio、信用卡水单、更多行程单平台 |
| macOS Apple 公证与签名 | 消除 `xattr` 步骤，下载即装即用 |
| MCP 生态 | 官方 Registry 同步、社区服务器一键安装与版本升级 |
| 可视化规则编辑器 | 把 YAML 规则与报销模板变成表单配置 |

## 文档

| 文档 | 内容说明 |
|---|---|
| [架构与 Crate 边界](docs/architecture.md) | 总体架构、Crate 职责、SQLite Schema、连接器抽象与打印引擎 |
| [Agent 与技能设计](docs/agent-design.md) | 状态机 Loop、读写隔离、确定性 Tools、AG-UI 卡片与 Skills |
| [业务闭环与模板规则](docs/business-workflow.md) | 6 步报销闭环、多源发票规则、三表规范、装订打印与异常处理 |
| [前端与 AG-UI 设计](docs/frontend-agui-design.md) | 三栏工作台布局、AG-UI 事件协议、卡片 Schema 与状态机 |
| [开发规范](docs/development-guidelines.md) | 代码风格、文件与函数行数红线、隐私脱敏规则与跨平台打包 |
| [Google 风格测试规范](docs/testing-guidelines.md) | 测行为不测实现、禁用自证测试、测试替身优先级与分层 |
| [经验与防线台账](docs/LESSONS.md) | Rule of Two 沉淀机制：把踩过的坑固化为编译期或 Lint 门禁 |
| [演示素材脚本](docs/video-script.md) | README / 演示录屏所用脱敏数据集与分镜说明 |

## 隐私与安全

Parity 面向真实财务票据场景设计，仓库强制执行多层隐私防线：

- **默认忽略敏感数据**：`.env`、`config/rules.yaml`、`data/`、`output/`、`*.db`、`*.pdf`、`*.ofd` 全部在 `.gitignore` 中默认屏蔽。
- **自动隐私门禁**：`just check-privacy`（集成于 pre-commit 钩子与 GitHub Actions CI）自动拦截密钥前缀、真实社会信用代码、本机个人路径与自定义 `.privacy-blocklist` 敏感词。
- **漏洞反馈**：详见 [SECURITY.md](SECURITY.md)。

## 参与贡献与开源协议

欢迎通过 Issue 或 Pull Request 参与共建！提交前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，并确保 `just ci` 全部通过。

<p align="center">
  <img src="https://img.shields.io/badge/Rust-2024%20Edition-orange.svg" alt="Rust 2024" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8.svg" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19" />
  <img src="https://img.shields.io/badge/Protocol-AG--UI-7C3AED.svg" alt="AG-UI" />
  <img src="https://img.shields.io/badge/Privacy-Local--First-10B981.svg" alt="Local-First" />
</p>

本项目基于 [MIT License](LICENSE) 开源。
