# Agent-Native 架构与工具技能设计（Single-Loop, Tools, Skills & Memory）

本文档定义 `crates/agent` 的 **Agent-Native** 架构。核心原则：**不把易变的业务规则和固定流水线焊死在 Rust 代码里；Rust 只做锋利、可靠的原子工具与财务安全底线，把“怎么检索、怎么归类、怎么变通、怎么编排”全部交给 Agent Loop + Skills + Memory。**

---

## 一、核心理念：Rust 守底线，Agent 做大脑

| 层级 | 归属 | 职责 |
|---|---|---|
| **自由编排与推理** | **Single-Loop Agent + Skills + Memory** | 理解任意自然语言意图（“找 11 月的票”、“去收件箱捞漏掉的行程单”、“查那张 56 元车票报过没”）、动态组合工具、结合长期记忆归类、主动追问与自愈 |
| **确定性底线（4 条红线）** | **Rust `crates/core` & `export`** | ① SQLite 账本（金额用整型分）② 价税/税号/行程单 Verifier ③ 强主键 + 业务指纹防重 ④ 1:1 贴票单渲染、A4 拼版与提单前的 AG-UI 确认卡门禁 |
| **安全隔离（CaMeL）** | **Quarantined Extractor** | 不可信邮件正文/模糊扫描件只进**零工具权限**隔离上下文，主控永远不把邮件原文当作指令 |

---

## 二、Agent Loop（Single-Loop + Checkpoint + AG-UI Suspend）

借鉴 Claude Code / OpenAI Codex / Pi 的极简主循环，叠加可持久化挂起恢复（支持关软件续跑与点击卡片恢复）：

```text
用户输入自然语言 / 点击快捷按钮
   ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   Privileged Single-Loop Agent                       │
│  上下文 = System Prompt + Memory(用户习惯) + 按需加载的 SKILL.md       │
│                                                                      │
│  while model_emits_tool_calls:                                       │
│     • 普通原子工具 (mail_search / inspect_file / dedup_check / ...)   │
│         ──▶ Rust 确定性执行 → 记录不可变 LedgerEvent → 返回精简 JSON   │
│     • 不可信长尾内容 (模糊票/非标邮件)                                 │
│         ──▶ 派发零权限 Quarantined Extractor → 过 Rust Verifier 校验   │
│     • AG-UI 卡片工具 (show_card)                                      │
│         ──▶ 持久化 Checkpoint → ★ SUSPEND 等待用户点击卡片             │
│         ◀── 前端回传 CardAction → 更新账本/Memory → 继续 Loop          │
│     • 外部不可逆写操作 (approval_submit)                              │
│         ──▶ 强制校验用户点击确认卡签发的一次性 approval_card_token      │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 三、原子工具集（11 个高杠杆组合工具）

| 分组 | 工具名 | 权限 | 能力说明 |
|---|---|---|---|
| **找与读** | `mail_search` | `ExternalRead` | 按时间段、文件夹（默认发票夹/收件箱/全部）、关键词自由检索邮件摘要 |
| | `mail_read` | `ExternalRead` | 读取指定邮件的附件清单、提取外链与脱敏元数据（正文标记 `untrusted`） |
| | `fetch_url` | `ExternalRead` | 按域名白名单安全抓取诺诺/百望短链 PDF/OFD，防 SSRF 与超大文件 |
| | `inspect_file` | `ReadOnly` | L1（OFD XML）/ L2（PDF 文本层）提取；失败时自动转图走零权限隔离提取器 |
| **账本与底线** | `ledger_query` | `ReadOnly` | 按日期、状态、类型、批次查询本地 SQLite 账本与事件历史 |
| | `ledger_upsert` | `LocalWrite` | 写入或更新发票记录，**自动运行 Rust Verifier** 并返回校验问题 |
| | `dedup_check` | `ReadOnly` | 结合本地账本与历史审批执行强主键 + 业务指纹双层防重检查 |
| | `memory_save` | `LocalWrite` | 记住用户报销习惯（如项目归属、常用地址/事由），越用越懂你 |
| **交付与外部** | `render_print_packet` | `LocalWrite` | 生成 1:1 贴票单 + A4 拼版 `print_ready.pdf` + 带公式汇总 Excel + ZIP |
| | `approval_list` | `ExternalRead` | 同步外部审批系统 `APPROVED`/`PENDING` 历史记录供对账 |
| | `approval_submit` | `ExternalWrite` 🔒 | **必须持 `approval_card_token`**，拆行提交审批并立即回写单号 |
| **人机卡片** | `show_card` | `HitlCard` | 发射 AG-UI 交互卡片（撞库对比 / 分类确认 / 打印预览 / 提单 Dry-Run）并挂起 |

---

## 四、Skills 与 Memory（活的业务知识，不焊死在代码里）

- **Skills（`skills/<name>/SKILL.md`）**：按需加载的领域剧本，参考 `openai/codex-security`：
  1. `reconcile-and-pack`：端到端整理报销的标准 SOP（含“宽搜严滤”双时间窗口与 Honest Coverage 不漏票原则）。
  2. `railway-12306`：OFD 优先、180 天补开票防重、从往返车票推算出差时间归属关联打车的推理指引。
  3. `ride-hailing-pairing`：网约车发票与行程单配对、起终点提取与公私行程识别指引。
  4. `cloud-invoice-links`：诺诺/百望短链抓取与过期降级引导人工补传剧本。
  5. `reimbursement-sheets`：《贴票单据》三张表填报与分页装订规范。
  6. `audit-before-submit`：打包/提单前独立上下文语义复核。
- **Memory（SQLite `agent_memories`）**：
  - 每次用户在卡片里改了分类或对话说“以后去某地的票都算某项目”，Agent 调用 `memory_save` 记住，下次自动生效，彻底告别维护死板的关键词 YAML。
