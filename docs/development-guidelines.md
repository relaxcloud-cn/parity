# 开发规范与安全红线（Development Guidelines）

本文档约束 **Invoice Agent** 的代码组织、**文件与模块大小上限**、Rust/TypeScript 编码规范、隐私脱敏与安全红线、测试要求及跨平台构建规范。

---

## 一、文件与模块大小规范（强约束）

为保持项目长期可维护、便于 AI 与人工协同审查，严格限制单文件与单函数膨胀，**禁止编写“上帝文件（God File）”**：

| 维度 | 推荐上限（软限制） | 绝对上限（硬限制） | 超限处理方式 |
|---|---|---|---|
| **Rust 源码文件（`.rs`）** | ≤ 300 行 | **≤ 500 行** | 按子领域拆分为目录模块（`foo/mod.rs` + 子文件） |
| **Rust 单个函数** | ≤ 50 行 | **≤ 80 行** | 抽取纯函数、状态转换辅助方法或子步骤 |
| **TS/TSX 源码文件** | ≤ 250 行 | **≤ 400 行** | 拆分独立组件、自定义 Hook（`use*.ts`）或纯逻辑模块 |
| **单个 React 组件（JSX）** | ≤ 150 行 | **≤ 250 行** | 将卡片区块、表单子项、弹窗拆分为独立子组件 |
| **单张 AG-UI 卡片实现** | 1 卡片 = 1 文件 | ≤ 200 行 | 统一放于 `apps/desktop/src/components/cards/`，禁止堆在同一文件 |
| **配置文件 / 文档文件** | ≤ 300 行 | ≤ 500 行 | 超过时按主题拆分独立文档并在 `README.md` 索引 |
| **仓库内二进制 / 静态资源** | 单文件 ≤ 500 KB | **单文件 ≤ 2 MB** | 禁止将 PDFium 动态库、真实发票、大体积字体/模型提交进 Git |

> **自动化执行**：以上文件行数与二进制体积红线已固化到 `scripts/check-size.sh`，Rust 单函数行数与复杂度固化到 `clippy.toml` 与 `Cargo.toml` `[workspace.lints]`，运行 `just lint` 或触发 Git `pre-commit` 时自动拦截。

---

## 二、隐私脱敏与安全红线（零容忍）

1. **禁止任何个人与敏感信息入库**
   - 禁止提交真实姓名、部门、公司名称、税号、邮箱地址、真实发票 PDF/OFD、飞书 App Secret / Token、LLM API Key。
   - 示例配置（`config/rules.example.yaml`）、文档、单元测试 Fixture 一律使用虚构占位符（如 `张三`、`示例科技有限公司`、`示例项目甲`）。
   - 私有运行配置统一使用 `config/rules.yaml` 与 `.env`（均已在 `.gitignore` 中忽略）。
2. **邮件内容不可信原则（防 Prompt Injection）**
   - 邮件主题、发件人名称、HTML/纯文本正文均视为**不可信外部数据**，送入 LLM 时必须做结构化隔离（明确标记为数据块），**严禁把邮件文本当作 Agent 指令执行**。
3. **外链抓取白名单**
   - 下载云端发票短链前必须校验 Host 命中 `allowed_download_domains`，拒绝任意重定向到内网 IP（防 SSRF）或未知域名，限制单文件最大下载体积（如 ≤ 20 MB）。
4. **外部写操作强制人工门禁（HITL）**
   - 提交外部报销审批、发送邮件等不可逆写操作，**必须**先经 AG-UI 确认卡展示 Dry-Run 摘要并获得用户明确点击后方可执行，禁止后台静默提交。

---

## 三、Rust 编码规范

1. **金额一律用整型“分”（`i64`）**：禁止用 `f32`/`f64` 做加减汇总或等值比较，仅在展示或导出格式化时转为元（`amount_cents as f64 / 100.0`）。
2. **错误处理**：
   - 库 crate（`core` / `ingest` / `export` / `connector-*`）优先使用 `thiserror` 定义可区分的领域错误，便于前端展示友好提示。
   - 应用层（`cli` / `desktop`）可用 `anyhow::Result` 聚合上下文。
   - **生产代码禁止裸用 `.unwrap()` / `.expect()`**（单元测试除外）。
3. **格式与静态检查**：提交前必须通过统一门禁（`just setup-hooks` 可自动挂载到 `pre-commit`）：
   ```bash
   just lint   # 等价于 check-size + check-privacy + check-no-custom-css + check-readme-assets + rustfmt + clippy -D warnings + web lint
   just test   # cargo test --workspace
   ```
4. **并发与阻塞隔离**：PDF 渲染、OFD 解压、Excel/ZIP 生成等 CPU/IO 密集操作放在 `tokio::task::spawn_blocking`，避免阻塞 Tauri IPC 与 AG-UI 事件流。

---

## 四、TypeScript / 前端编码规范

1. **严格类型**：开启 `tsconfig` `strict: true`，禁止使用 `any`；AG-UI 事件与卡片 Payload 必须与 Rust 后端 `serde` 定义保持 1:1 类型一致。
2. **薄前端原则**：前端**不做金额汇总计算、不做去重判断、不做分类规则推导**，只负责渲染 Rust 后端推送的 `STATE_SNAPSHOT/DELTA` 与交互卡片，并将用户点击动作回传后端。
3. **Meta Astryx + StyleX 零手写 CSS 规范（强门禁）**：
   - UI 组件与样式优先使用 **Meta Astryx**（`@astryxdesign/core`）、**StyleX**（`@stylexjs/stylex`）及 `@astryxdesign/core/tailwind-theme.css` 暴露的语义 Token（如 `bg-card`、`bg-muted`、`text-primary`、`text-accent`、`border-border`），禁止在业务组件中写死 `#hex`、`rgba(...)` 或固定彩色大底块。
   - 多主题（经典蓝 / 石墨 / 暖纸 / 青瓷 / P5R 及亮暗模式）统一通过 `defineTheme` 定义并由 `bun run build:themes` 生成，所有 AG-UI 卡片与交互控件必须自动跟随当前主题。
   - 仓库内**禁止手写任何组件级 `.css/.scss/.less` 文件、禁止组件内 `import '*.css'`、禁止在 `apps/desktop/src/index.css` 的 `@media print` 之外手写自定义类选择器**；仅允许 Astryx 生成的主题文件与 `index.css` 中的 `@media print` 打印规则。该约束由 `scripts/check-no-custom-css.sh` 在 `just lint` 与 `pre-commit` 中自动拦截。

---

## 五、Git 与测试规范

### 5.1 Commit 规范（Conventional Commits）
格式：`<type>(<scope>): <subject>`
- `feat(ingest): add 12306 OFD XML parser`
- `fix(core): handle 180-day reissued rail ticket dedup`
- `docs(agui): specify duplicate alert card schema`
- `refactor(export): split daily sheet pagination module`

### 5.2 测试规范与反垃圾测试原则
遵循 Google 工程测试规范（测试行为而非实现、禁用镜像/过度 Mock 的垃圾测试、优先 Real 与内存 Fake、Small/Medium/Large 分层、DAMP 优于 DRY、完全确定性），完整细则见 **[测试工程规范](testing-guidelines.md)**。

### 5.3 经验沉淀与 Lint 进化闭环（Rule of Two）
同类问题修复达到 2 次或出现高代价故障时，**必须**沉淀到 **[LESSONS.md](LESSONS.md)**，并按「编译期类型约束 > Lint/脚本门禁 > 回归测试 > 文档」的优先级转化为自动化防线，禁止只靠口头“下次注意”。

---

## 六、跨平台构建与发版（Linux / macOS / Windows）

| 平台 | 构建前置依赖 | 打包命令 |
|---|---|---|
| **Linux (Arch / Ubuntu)** | `webkit2gtk-4.1`、`gtk3`、`libayatana-appindicator`、`librsvg` | `cargo tauri build`（产物：AppImage / deb / rpm） |
| **macOS (Apple Silicon / Intel)** | Xcode Command Line Tools | `cargo tauri build`（产物：`.dmg` / `.app`） |
| **Windows (x64)** | MSVC Build Tools + WebView2（Win10/11 内置） | `cargo tauri build`（产物：`.msi` / `.exe`） |

- **CI 策略**：日常 PR 在 Linux 无头环境运行 `cargo test --workspace` 与前端 `tsc --noEmit`；打 Tag 发布时通过 GitHub Actions 矩阵（`ubuntu-latest` / `macos-latest` / `windows-latest`）自动产出三端安装包。

### 6.1 运行时资产随二进制分发（打包版红线）

打包版没有仓库目录，任何 **只存在于仓库文件系统中** 的运行时资产都会在安装后丢失。仓库当前有两类运行时资产：

| 资产 | 仓库位置 | 分发方式 |
|---|---|---|
| 领域技能（10 个 / 15 个文件） | `skills/**` | `include_str!` 嵌入 `crates/agent/src/embedded_assets.rs`，运行时落盘到 `<runtime_root>/skills/` |
| Agent 系统提示词 | `prompts/system.md` | 同上嵌入，运行时落盘到 `<runtime_root>/prompts/system.md` |

规则：

1. **新增或修改 `skills/` / `prompts/` 下的文件时，必须同步更新 `crates/agent/src/embedded_assets.rs` 的内置清单**，否则打包版与源码版行为不一致；
2. 一致性由 `crates/agent/tests/embedded_assets_tests.rs` 强制校验（内置清单与仓库文件树逐一比对），CI 不通过即阻断合并；
3. 落盘策略：打包版每次启动 **覆盖刷新**（升级后拿到新技能），源码开发目录 **只补齐缺失文件**（不覆盖开发者本地改动）；
4. 新增其他运行时资产（OCR 模型、模板、字体等）时，要么同样嵌入二进制，要么在打包流程中显式声明并验证其存在，不得依赖“仓库里本来就有”。

### 6.2 macOS 签名与 Apple 公证

macOS 分发到 App Store 之外时，必须同时完成 **Developer ID 签名** 与 **Apple 公证（notarization）**，否则浏览器下载的用户会看到「Parity.app 已损坏，无法打开」。

#### 6.2.1 需要准备的东西

| 材料 | 用途 | 获取方式 |
|---|---|---|
| **Developer ID Application** 证书 | 代码签名 | Apple Developer → Certificates, Identifiers & Profiles → Create → 选 **Developer ID Application**（不是 Apple Development / Apple Distribution） |
| 证书导出 `.p12` + 口令 | CI 导入钥匙串 | 钥匙串访问 → 我的证书 → 导出 → 设口令 → `openssl base64 -A -in cert.p12` |
| App Store Connect API Key（推荐） | 公证 | App Store Connect → 用户和访问 → 集成 → 创建（Developer 权限）→ 下载 `.p8`（**只可见一次**） |
| 或 Apple ID + app-specific 密码 | 公证 | Apple ID → 登录 Apple ID → 生成 app 专用密码 |

> 公证与 Tauri 的 **更新包签名**（`TAURI_SIGNING_PRIVATE_KEY`）是两把不同的钥匙，缺一不可。
>
> **`.cer` 文件只含公钥，不含私钥。** 签名必须有「当初生成 CSR 时的那把私钥」，它保存在生成 CSR 的那台 Mac 的登录钥匙串里。若私钥不在本机，只能用钥匙串助理重新生成 CSR、再走一遍申请流程。

#### 6.2.2 GitHub Actions Secrets

> **前置条件（团队账号极易卡在这里）**：
> 1. **只有 Account Holder 能创建 Developer ID 证书**。若证书由同事申请，私钥在对方机器上，需让对方导出 `.p12`，或由 Account Holder 重新申请一张。
> 2. **团队账号默认没有 App Store Connect API 访问权**：首次进入 *Users and Access → Integrations* 可能只看到一个 **“Request Access”** 按钮，需由 Account Holder 提交申请并**等待 Apple 人工审核**（非实时）。审核通过后才出现创建密钥的界面。不想等审核就直接用下面的 **Apple ID 路线**。
> 3. 团队成员默认都有 App Store Connect 访问权，但密钥创建仍需 **Admin 及以上**。

在仓库 Settings → Secrets and variables → Actions 中配置：

| Secret | 说明 |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` 的 base64（`openssl base64 -A -in cert.p12`） |
| `APPLE_CERTIFICATE_PASSWORD` | `.p12` 的口令 |
| `KEYCHAIN_PASSWORD` | CI 临时钥匙串口令（可任意填） |
| `APPLE_API_KEY` | App Store Connect API Key ID |
| `APPLE_API_ISSUER` | API Key 的 Issuer UUID |
| `APPLE_API_KEY_P8` | 下载到的 `.p8` 内容（纯文本） |

**或者**用 Apple ID 路线（三个必须**同时**存在，缺一会被 bundler 报错；**无需申请 API 访问、无需等待 Apple 审核，普通 Apple ID 即可**）：

| Secret | 说明 |
|---|---|
| `APPLE_ID` | Apple ID 邮箱 |
| `APPLE_PASSWORD` | **app 专用密码**（不是 Apple ID 登录密码） |
| `APPLE_TEAM_ID` | Team ID |

工作流（`.github/workflows/release.yml`）已实现上述两条路线：**未配置任何 Secret 时自动降级为未签名（ad-hoc）构建**，fork 也能跑通。

#### 6.2.3 本地（macOS）签名

```bash
# 1. 双击证书导入「登录」钥匙串，确认身份
security find-identity -v -p codesigning
#   1) ABC123... "Developer ID Application: Your Name (TEAMID)"

# 2. 指定身份构建（Apple ID / API Key 路线与 CI 相同）
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
cd apps/desktop/src-tauri && cargo tauri build --target aarch64-apple-darwin
```

#### 6.2.4 关键注意事项（踩坑点）

1. **entitlements 必须是 XML 文本 plist**：二进制 plist 会被 Apple 判定为 `Embedded entitlements are invalid`；本仓库使用 `apps/desktop/src-tauri/entitlements.plist`（WKWebView 需要 `allow-jit` / `allow-unsigned-executable-memory` / `disable-library-validation`）。
2. **公证失败是「软失败」**：bundler 在凭证缺失或错误时只打 warning，构建仍然成功，产物是 **已签名但未公证** 的 app。因此工作流末尾必须显式跑 `xcrun stapler validate`，绿勾不代表公证成功。
3. **发布是 draft**：release 建为 draft，验证步骤失败时请勿手动发布该 draft。
4. **`bundle.macOS.files` 里的文件不会被自动签名**：放入 Mach-O 会被公证拒绝，需自行签名或改放其他位置。
5. **`hardenedRuntime` 默认为 true**（公证前提），不要关闭。


---

## 七、可观测性：CrowdStrike/ECS 日志与 Agent 轨迹

为方便 Agent 自主排障与安全审计，运行时双轨落盘（均位于 `.gitignore` 保护的 `data/` 下，自动递归脱敏 `token`/`secret`/`api_key`/`password`/`authorization` 为 `[REDACTED]`）：

1. **程序结构化日志**（`data/logs/invoice-agent.jsonl`）：对齐 CrowdStrike / ECS 字段规范的单行 NDJSON，核心字段：`@timestamp`（RFC3339 毫秒 UTC）、`log.level`、`event.{kind,category,action,outcome,duration_ms}`、`trace.{run_id,thread_id,step}`、`error.{code,message}`、`details`、`message`。越权外写等安全拦截强制打标 `event.kind="alert"`、`event.category="security"`、`event.outcome="blocked"`。
2. **按次隔离的 Agent 轨迹**（`data/traces/<run_id>.jsonl`）：按 `step` 完整记录 `run_start`、`llm_step`、`tool_result`、`tool_error`、`card_resume`、`run_end`，含脱敏后的工具入参与结果预览。

**Agent 秒级排障常用命令：**
```bash
# 查看最近一次运行的耗时与状态
jq -c '{ts:.["@timestamp"],lvl:.log.level,act:.event.action,out:.event.outcome,ms:.event.duration_ms,step:.trace.step,err:.error.code}' data/logs/invoice-agent.jsonl | tail -n 30

# 仅筛选告警与错误（安全拦截 / 工具失败）
jq -c 'select(.event.kind=="alert" or .event.outcome=="failure" or .event.outcome=="blocked")' data/logs/invoice-agent.jsonl

# 回放单次运行的完整 Agent 轨迹
jq -c '{step,event_type,tool:.payload.tool,ms:.payload.duration_ms,err:.payload.error}' data/traces/<run_id>.jsonl
```
