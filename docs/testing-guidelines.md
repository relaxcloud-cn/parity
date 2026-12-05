# 测试工程规范（Testing Guidelines — Google Engineering Style）

本文档参考 **Google Software Engineering（SWE Book / Testing on the Toilet）** 工程规范制定，核心目标是：**让每一个测试都真正守住业务不变量，坚决杜绝凑数、脆弱、自证式的“垃圾测试”。**

---

## 一、核心原则

### 1. 测试行为，不测试实现（Test Behavior, Not Implementation）
- 测试只通过**公开 API / 领域接口**验证可观察的输出、状态变化与业务不变量。
- **检验标准**：当你重构内部数据结构、拆分私有函数或更换底层算法（但不改变外部行为）时，**现有测试应当全部保持绿灯**。如果改内部实现导致大量测试报错，说明这些测试写坏了。

### 2. 坚决禁止的“垃圾测试”反模式（Ban List）
Code Review 中发现以下测试**直接删除，不予合并**：
- **自证 / 镜像测试**：把被测函数里的公式或 `if/else` 原封不动抄到测试里算一遍，或者只测 `struct` 字段赋值、自动派生的 `Clone/Serialize`。
- **过度 Mock 的交互验证测试**：写满 `expect(mock.foo()).times(1)` 去验证内部调了几个私有步骤；这类测试与实现强耦合，重构必红，真出业务 Bug 却常绿。
- **无脑大块 Snapshot 测试**：把几百行 HTML/JSON 整块快照对比，导致每次微调样式都机械执行 `update-snapshot`，失去审查意义。
- **纯为刷覆盖率的凑数测试**：为了追求 100% coverage 而给无业务逻辑的 glue code 写空断言（例如只断言 `is_ok()` 却不验返回值）。

### 3. 测试替身优先级（Google Test Doubles Hierarchy）
能用真的就不用假的，按以下优先级严格选择：
1. **Real（真实实现，首选）**：如内存 SQLite（`Connection::open_in_memory()`）、真实的 OFD/XML 解析器 + 脱敏合成 Fixture。
2. **Fake（内存轻量实现，次选）**：为外部 I/O Trait 编写有真实状态逻辑的内存 Fake，例如 `InMemoryApprovalProvider` 实现 `ApprovalProvider`，支持插入历史单据与记录已提交单据。
3. **Stub（固定返回）**：仅用于模拟不可控的错误响应（如网络超时、短链 404）。
4. **Mock（最后手段）**：仅在必须验证**不可逆外部副作用边界**时使用（例如验证 `dry_run = true` 时绝不会发起任何外部写请求）。

### 4. 可读性优先：DAMP 优于 DRY
- 生产代码追求 DRY（Don't Repeat Yourself），但**测试代码追求 DAMP（Descriptive And Meaningful Phrases）**。
- 每个测试函数应做到**不跳文件就能一眼看懂前置条件、动作与预期**；共用数据构造使用流畅的 Builder（如 `InvoiceBuilder::rail().travel_date(...).amount_cents(5600)`），避免把断言藏进多层通用 helper。

### 5. 确定性与完全隔离（Hermetic & Deterministic）
- 严禁依赖系统当前时间（`Utc::now()`）、真实环境变量、公网请求、随机未固定种子或测试执行顺序。
- 涉及日期/时间的逻辑（如 180 天补开票、出差时间窗口）必须通过参数传入基准日期或注入 `Clock`。

---

## 二、Google 测试规模分层（Small / Medium / Large）

| 规模 | 运行环境 | 时长目标 | 允许依赖 | 本项目落点 |
|---|---|---|---|---|
| **Small（单元测试）** | 单进程内存 | < 10 ms / 用例 | 零网络、零磁盘、零真实时钟 | `crates/core`（去重、分类、金额计算）、`crates/ingest`（纯解析逻辑）、`crates/export`（分页与金额聚合） |
| **Medium（集成测试）** | 本机隔离目录 / 内存 DB | < 500 ms / 用例 | 内存 SQLite、临时目录 `tempfile`、脱敏合成 Fixture、Fake Connector | `tests/` 下端到端流水线（解析 → 入库 → 查重 → 分类 → 导出 PDF/Excel/ZIP） |
| **Large（端到端冒烟）** | 本地真实环境 | 手动触发 | 真实外部沙箱 / Tauri GUI（**不进 PR CI 门禁**） | 发版前人工验收飞书连接器与打印版式 |

---

## 三、编写与命名约定

- **单测单一职责**：一个 `#[test]` 只验证一个行为或边界条件（如“驳回状态的历史审批不应触发重复拦截”）。
- **结构清晰**：遵循 `// Arrange` → `// Act` → `// Assert` 三段式，失败断言必须带清晰的上下文说明。
- **命名格式**：`<subject>_<scenario>_<expected_behavior>`，例如：
  - `dedup_reissued_rail_ticket_hits_business_fingerprint`
  - `dedup_rejected_approval_does_not_block_resubmission`
  - `daily_sheet_rolls_over_after_four_items_and_paginates_at_twelve`

---

## 四、本项目高价值不变量必测清单

每次改动核心模块时，以下业务不变量必须有对应的 Small/Medium 测试锁死：
1. **金额零误差**：整型“分”汇总、税额校验（`不含税 + 税额 == 价税合计`）、大写金额转换。
2. **跨期防重报**：12306 补开票（开票日晚于乘车日，但业务指纹命中历史已通过审批）必拦；历史状态为 `REJECTED`/`CANCELED` 必放行。
3. **出差窗口归类**：命中出差目的地的往返车票自动推算窗口；窗口内关联打车归入差旅，窗口外本地打车归入日常。
4. **贴票单分页约束**：日常报销 4 行换单、12 行换页；差旅报销 2 行换页；附单据张数统计准确。
5. **安全护栏**：外链抓取拒绝非白名单域名与内网 IP（防 SSRF）；`dry_run = true` 绝不调用真实提单接口。
