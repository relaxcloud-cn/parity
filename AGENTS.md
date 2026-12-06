# AGENTS.md — Invoice Agent 工程协同指令

本文件面向所有在本仓库工作的开发者与 AI Coding Agent。开始修改代码前请先遵守以下硬约束。

## 1. 必读文档
- 架构与 Crate 边界：`docs/architecture.md`
- Agent Loop、Tools 与 Skills：`docs/agent-design.md`
- 业务闭环与模板规则：`docs/business-workflow.md`
- 前端与 AG-UI 卡片规范：`docs/frontend-agui-design.md`
- 开发与文件大小规范：`docs/development-guidelines.md`
- Google 风格测试原则：`docs/testing-guidelines.md`
- 历史踩坑与防线台账：`docs/LESSONS.md`

## 2. 提交前强制门禁命令
任何代码或文档改动完成后，必须运行并通过：
```bash
just lint   # 文件大小 + 隐私脱敏 + 零手写 CSS + rustfmt + clippy -D warnings + web lint
just test   # cargo test --workspace
```

## 3. 核心红线（零容忍）
1. **文件与函数大小**：
   - `.rs` 软上限 300 行 / 硬上限 500 行；单函数 ≤ 80 行（Clippy 强制拒绝）。
   - `.ts/.tsx` 软上限 250 行 / 硬上限 400 行；单张 AG-UI 卡片独立文件 ≤ 200 行。
   - `.md/.yaml` 软上限 300 行 / 硬上限 500 行；仓库内单文件 ≤ 2 MB。
2. **隐私脱敏**：严禁把真实姓名、公司税号、私有项目/城市名、真实发票或密钥写入任何可提交文件。
3. **财务确定性**：金额一律用整型 `i64`（分）；生产代码禁止 `.unwrap()` / `.expect()` / `panic!()` / `float_cmp`。
4. **测试质量（Google 规范）**：只测行为不测实现；禁止自证/镜像测试与过度 Mock；优先 Real / 内存 Fake；测试必须 Hermetic & Deterministic。
5. **薄前端 & AG-UI 卡片优先**：前端不写业务计算；Agent 通过 AG-UI 卡片驱动用户点击确认，禁止堆砌长篇文字；外部写操作必须经过 Dry-Run 确认卡。
6. **Meta Astryx + StyleX 零手写 CSS**：前端使用 `@astryxdesign/core` 组件、StyleX（`@stylexjs/stylex`）与 Astryx 语义 Token；主题由 `defineTheme`（`bun run build:themes`）生成，所有 AG-UI 卡片跟随当前主题与亮暗模式，禁止手写 `.css/.scss/.less` 文件或 `@media print` 外的自定义类选择器（`scripts/check-no-custom-css.sh` 强制拦截）。

## 4. Bug 修复后的沉淀闭环（Rule of Two）
- 当修复一个高代价 Bug 或同类问题第 2 次出现时：**必须**同步更新 `docs/LESSONS.md`，并按「编译期约束 > Lint/脚本门禁 > 回归测试 > 文档」的优先级固化自动化防线，避免重复踩坑。
