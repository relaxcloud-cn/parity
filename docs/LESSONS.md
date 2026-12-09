# 经验沉淀与防线进化台账（LESSONS & Lint Evolution）

本文件用于沉淀开发与使用过程中踩过的坑。**核心原则：不要靠“下次注意”解决重复问题，凡是能用编译器、Lint 或测试拦住的坑，必须固化为自动化防线。**

---

## 一、沉淀与升级机制（Rule of Two）

### 触发条件

满足以下任一条件时，**必须在同一个 PR 中更新本文件**：

1. **同类问题修复达到第 2 次**（Rule of Two）；
2. 出现过**高代价故障**（如金额算错、重复报销漏拦、隐私信息险些入库、打包后跨平台崩溃）。

> **Commit 记录约定**（避免 Git SHA 循环依赖）：
> - **推荐（同 PR 双提交）**：先提交修复与自动化防线代码拿到 7 位短 SHA，再追加 `docs(lessons): add L-XXX` 记录 `fix: <sha>`（用 `git show <sha>` 可直接查看修改前后的完整 diff；若定位到问题引入提交，可补充 `introduced: <sha>`）。
> - **单提交兜底**：若必须在单次提交中完成，填修复前的基线提交 `before: <sha>`（即提交前的 `HEAD`），方便回溯修改前的代码状态。
> - **初始化预设规则**：尚无历史故障提交的基线红线，填 `baseline`。

### 防线升级阶梯（优先选靠前的层级）

每条 Lesson 必须明确写清已落地的“自动化防线”，按有效性从高到低选择：

1. **L1 编译期 / 类型约束**（最强）：如用 `i64` 分（或新类型 `Cents(i64)`）替代浮点金额，让错误代码根本编不过。
2. **L2 静态 Lint / 脚本门禁**：加进 `Cargo.toml` `[workspace.lints]`、`clippy.toml`、`biome.json`、`scripts/check-size.sh` 或 `scripts/check-privacy.sh`。
3. **L3 自动化回归测试**：按 [测试规范](testing-guidelines.md) 补充一条针对根因的 Small / Medium 回归测试。
4. **L4 文档与 Review 检查项**（兜底）：仅在确实无法静态/单测自动化时，记录在本文档与根目录 `AGENTS.md` 中。

---

## 二、Lesson 记录模板

```markdown
### L-XXX: <简短标题>

- **日期 / 领域**: YYYY-MM-DD | core / ingest / agent / export / desktop
- **关联 Commit**: `fix: <7位短SHA>`（可选补充 `introduced: <7位短SHA>`；单提交填 `before: <7位短SHA>`；预设基线填 `baseline`）
- **症状**: 发生了什么问题或重复修了什么。
- **根因**: 为什么会反复出现。
- **正确做法**: 之后统一怎么写。
- **自动化防线**: [L1/L2/L3/L4] 具体落地的 Lint 规则、脚本或测试名。
```

---

## 三、已沉淀的 Lessons

### L-001: 严禁使用邮件接收时间或开票日期判断发票是否已报销

- **日期 / 领域**: 2026-12-06 | core / reconciler
- **关联 Commit**: `baseline`（项目初始化预设防线）
- **症状**: 铁路电子客票可在乘车后 180 天内补开，导致旧行程的发票在数月后才进入邮箱；若按邮件时间增量过滤，会把早已报销过的行程再次纳入报销。
- **根因**: 邮件时间 ≠ 实际业务消费时间，且纸质报销凭证与后续补开的电子发票号可能不同。
- **正确做法**: 一律结合外部历史审批记录，使用「强主键（发票号/电子客票号）+ 业务指纹（乘车日期|车次|起终点|金额分）」双层对账去重。
- **自动化防线**: [L3] `crates/core` 必测不变量清单（`dedup_reissued_rail_ticket_hits_business_fingerprint`）。

### L-002: 严禁使用浮点数（`f32`/`f64`）进行金额计算或等值比较

- **日期 / 领域**: 2026-12-06 | core / export
- **关联 Commit**: `baseline`（项目初始化预设防线）
- **症状**: 浮点累加产生 `0.01` 级精度漂移，导致 `不含税 + 税额 == 价税合计` 校验误报或汇总差 1 分钱。
- **根因**: IEEE-754 二进制浮点无法精确表示十进制小数。
- **正确做法**: 全链路领域模型与 SQLite 统一使用 `amount_cents: i64`（分），仅在 UI 展示或导出格式化时转元。
- **自动化防线**: [L2] `Cargo.toml` 已开启 `clippy::float_cmp = "deny"`。

### L-003: 严禁将个人姓名、真实税号、私有项目/城市名或真实发票写入仓库

- **日期 / 领域**: 2026-12-06 | repo / security
- **关联 Commit**: `baseline`（项目初始化预设防线）
- **症状**: 配置文件、文档示例或测试夹具容易顺手带入真实个人信息与发票原件。
- **根因**: 缺少脱敏模板边界与提交前自动扫描。
- **正确做法**: 仓库内文档、示例配置和测试夹具一律使用虚构占位符；真实配置放 `config/rules.yaml`（已 `.gitignore`），可在本地建 `.privacy-blocklist` 拦截私有敏感词。
- **自动化防线**: [L2] `scripts/check-privacy.sh` + `.githooks/pre-commit` + `.gitignore`。

### L-004: 生产代码禁止 `.unwrap()` / `.expect()` 与超大“上帝文件”

- **日期 / 领域**: 2026-12-06 | repo / quality
- **关联 Commit**: `baseline`（项目初始化预设防线）
- **症状**: 解析畸形 PDF/XML 时裸 `unwrap()` 直接让整个 GUI 崩溃；单文件动辄上千行导致人工与 Agent 维护困难。
- **根因**: 缺乏硬性静态门禁。
- **正确做法**: 库层统一返回 `Result` 与 `thiserror` 领域错误；超过软上限主动拆模块。
- **自动化防线**: [L2] `Cargo.toml` 开启 `unwrap_used/expect_used/panic/too_many_lines = "deny"`（测试代码除外，见 `clippy.toml`）+ `scripts/check-size.sh` 硬上限门禁。

### L-005: 严禁对数字错误码做裸子串匹配，且飞书 Mail v1 查询必须显式带 `folder_id`

- **日期 / 领域**: 2026-12-07 | agent / connector-feishu
- **关联 Commit**: `before: ad90f6b`
- **症状**: 飞书邮箱检索反复弹出「飞书授权已失效（错误码 4039）」要求重复扫码，扫码成功后立刻再次弹出，陷入死循环。
- **根因**: 一方面 `FeishuMailSource::search_messages` 在未传 `folder` 时未传 `folder_id`（飞书 Mail v1 强制要求 `folder_id` 或 `label_id`，否则报 `code 4039`）；另一方面 `is_feishu_auth_error` 对 `"403"` 做了裸 `.contains()` 匹配，导致 `4039` 被误判为 HTTP 403 授权失效。
- **正确做法**: 数值错误码一律按数字边界精确匹配（前后不可紧跟 ASCII 数字）；飞书 Mail v1 未指定目录时默认传 `folder_id=INBOX`。
- **自动化防线**: [L3] `crates/agent/src/tools/feishu_auth.rs::tests::numeric_error_codes_require_digit_boundaries` + `crates/connector-feishu/tests/feishu_connector_tests.rs`（mock 服务端对缺失 `folder_id`/`label_id` 返回 `code 4039`）。

### L-006: 前端版本号禁止硬编码，且禁止将原始 Release Markdown 塞入 `maxLines` 悬浮截断框

- **日期 / 领域**: 2026-12-09 | desktop / updater
- **关联 Commit**: `fix(updater)`（本提交）
- **症状**: 发版 `v0.2.0` 后，Web 开发模式启动仍反复弹出 `v0.2.0`「前往 Release 下载」提示；且悬停更新说明时弹出大块白底纯文本 Tooltip，将原始 Markdown 符号与面向首次装机的 macOS `xattr` 终端命令全部暴露给已安装用户。
- **根因**: 一是 `apps/desktop/src/lib/updaterApi.ts` 硬编码了 `APP_VERSION = "0.1.0"`，发版同步 `package.json` / `tauri.conf.json` / `Cargo.toml` 时漏改；二是 Astryx `<Text maxLines={2}>` 截断超长文本时会自动把原始字符串塞入原生悬浮 Tooltip，未对 Release `body` 做清洗过滤；三是未限制自动更新浮层仅在支持一键安装的 Tauri 桌面端自动弹出。
- **正确做法**: 前端版本号直接从 `package.json` 单一事实源导入（`pkg.version`），杜绝多处硬编码失步；展示给用户的更新摘要必须过滤首次安装排障段落与 Markdown 标记，并用普通 `line-clamp-2` 渲染；右下角自动更新浮层仅在 `isTauriRuntime()` 下自动触发。
- **自动化防线**: [L1] `updaterApi.ts` 编译期绑定 `package.json` 版本号（TypeScript `resolveJsonModule` 强类型校验）+ `formatUpdateSummary()` 统一清洗 Release 摘要。

### L-007: README 引用的媒体与文档链接必须真实存在，禁止在导航里挂已停产的演示素材

- **日期 / 领域**: 2026-12-09 | repo / docs
- **关联 Commit**: `baseline`（本提交）
- **症状**: 文档导航里长期挂着 `docs/video-script.md`，而该文档描述的是一份早已停产、且与仓库中真实 P5R 录屏完全对不上的 1080p 合成宣传片；README 里的图片与链接也缺少任何存在性校验，素材被改名或删除后只能靠人肉发现。
- **根因**: 文档与媒体没有进入任何自动化门禁，媒体资产与 README 之间缺少双向引用约束。
- **正确做法**: ① 演示媒体文档必须描述 **当前真实存在** 的产物（录屏 / 截图 / 数据集三者一一对应）；② README 中引用的每一个本地资源路径都必须真实存在；③ `docs/assets/` 下的每个素材都必须被至少一个 README 引用，否则视为陈旧产物。
- **自动化防线**: [L2] `scripts/check-readme-assets.sh`（校验本地引用存在性 + 反向孤儿素材检测），已接入 `just lint`、`.githooks/pre-commit` 与 `.github/workflows/{ci,release}.yml`。

### L-008: 打包版不得依赖仓库文件系统中的运行时资产

- **日期 / 领域**: 2026-12-09 | repo / packaging
- **关联 Commit**: `baseline`（本提交）
- **症状**: 打包版桌面端（`tauri build` 产物）没有仓库目录，运行时根目录落在系统应用数据目录；`skills/` 与 `prompts/system.md` 根本不存在，导致 Agent **静默丢失全部 10 个领域技能**（12306 解析、网约车配对、替票、防重、贴票剧本等），且系统提示词退化到另一套兜底规则文本。源码版完全正常，因此问题只在真实用户手里暴露。
- **根因**: 运行时资产与二进制之间没有分发契约；`tauri.conf.json` 也未声明 `bundle.resources`，仓库目录里的文件默认不会跟着安装包走。
- **正确做法**: ① 所有运行时资产要么随二进制嵌入，要么在打包流程中显式声明并验证存在，不得“仓库里本来就有”；② 嵌入副本与仓库源文件必须逐字节一致，不一致由测试阻断；③ 落盘策略区分环境：打包版每次启动覆盖刷新（升级生效），源码开发目录只补齐缺失文件（不覆盖本地改动）。
- **自动化防线**: [L3] `crates/agent/tests/embedded_assets_tests.rs`（内置清单与 `skills/`、`prompts/` 文件树逐项比对 + 落盘行为测试）+ [L2] `apps/cli/src/web/server.rs::ensure_skill_dir_populated` 与 `apps/desktop/src-tauri/src/bootstrap.rs` 的启动补齐逻辑；规则写入 [开发规范](development-guidelines.md) 第 6.1 节。

### L-009: 公证/签名这类“外部副作用”禁止用构建绿灯当成功信号

- **日期 / 领域**: 2026-12-09 | repo / packaging
- **关联 Commit**: `baseline`（本提交）
- **症状**: Apple 公证的凭证缺失或失效时，Tauri bundler 只打一条 warning 就继续，CI 依旧绿灯，产出的是 **已签名但未公证** 的 app；用户下载后仍会看到「Parity.app 已损坏，无法打开」，且报错信息完全指不到 CI 头上。同类坑还有：entitlements 被存成二进制 plist 时，Apple 公证报 `Embedded entitlements are invalid`，而构建本身毫无异常。
- **根因**: 把“外部服务的结果”当成了“本地构建的返回值”；且配置文件的合法性（XML vs 二进制）没有任何校验。
- **正确做法**: ① 凡是需要外部系统确认的步骤（公证、上传、发布），必须在 CI 里显式校验其产物（`xcrun stapler validate`），并把发布物保持为 draft，确认通过后再手动发布；② 关键配置文件必须能被静态校验（plist 必须是 XML 文本、必须被 `tauri.conf.json` 真实引用）；③ 凭证必须成组出现，缺一即整体降级为未签名构建，不允许半配置状态进入 bundler。
- **自动化防线**: [L2] `scripts/check-macos-signing.sh`（校验 entitlements 为 XML plist、包含 WKWebView 必需的三项 entitlement、被 `tauri.conf.json` 引用、工作流含导入证书/准备凭证/`stapler validate` 三个步骤），已接入 `just lint`、pre-commit 与 CI / Release；凭证成组逻辑写在 `.github/workflows/release.yml` 的 `Prepare Apple notarization credentials` 步骤（API Key 与 Apple ID 两条路线都要求完整才启用）。
