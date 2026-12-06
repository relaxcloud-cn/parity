# Contributing to Parity

感谢你对 **Parity（对数）** 的关注！无论你是提交 Bug 反馈、改进文档、新增连接器还是优化 AG-UI 卡片，我们都非常欢迎。

---

## 开发环境准备

1. 安装 [Rust](https://rustup.rs/)（1.85+，2024 Edition）、[Bun](https://bun.sh/)（1.1+）与 [just](https://github.com/casey/just)。
2. 克隆仓库并初始化本地配置与 Git 钩子：

```bash
cp .env.example .env
cp config/rules.example.yaml config/rules.yaml
just setup-hooks
```

---

## 工程红线（提交前必读）

详细规范见 [docs/development-guidelines.md](docs/development-guidelines.md) 与 [docs/testing-guidelines.md](docs/testing-guidelines.md)，核心要求如下：

1. **零隐私泄漏**：
   - 严禁在代码、测试、文档或 Commit 信息中包含真实姓名、公司税号、邮箱、私有项目名、真实发票文件或 API 密钥。
   - 测试与示例请使用脱敏占位符（如 `示例科技有限公司`、`91110000XXXXXXXXXX`）。
2. **财务确定性**：
   - 金额统一使用整型 `i64`（分），禁止浮点金额计算。
   - 生产 Rust 代码禁止 `.unwrap()` / `.expect()` / `panic!()` / `unsafe`。
3. **文件与函数规模**：
   - `.rs` 软上限 300 行 / 硬上限 500 行；单函数 ≤ 80 行。
   - `.ts` / `.tsx` 软上限 250 行 / 硬上限 400 行；单张 AG-UI 卡片 ≤ 200 行。
   - `.md` / `.yaml` / `.yml` 软上限 300 行 / 硬上限 500 行；单文件 ≤ 2 MB。
4. **测试质量**：
   - 遵循 Google 风格测试原则：测行为不测实现，避免过度 Mock，确保测试 Hermetic & Deterministic。

---

## 提交与 Pull Request 流程

1. 从 `main` 切出特性分支（如 `feat/imap-oauth`、`fix/12306-ofd-parser`）。
2. 遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范撰写 Commit 信息（如 `feat(ingest): ...`、`fix(desktop): ...`、`docs: ...`）。
3. 提交 PR 前务必在本地运行并通过全量门禁：

```bash
just ci
```

4. 如修复了高代价 Bug 或同类问题第二次复发，请按 Rule of Two 同步更新 [docs/LESSONS.md](docs/LESSONS.md) 并补充自动化防线。
