---
name: approval-history-bootstrap
description: 可选的历史报销审批冷启动同步、本地底库检索与报销习惯提炼剧本（仅当用户明确要求同步历史审批或执行 /bootstrap 时使用）
requires: feishu_approval
disable-model-invocation: true
---

# 历史报销审批冷启动与本地底库剧本（可选）

## 适用前提
- **严格可选**：用户不连接飞书审批时，依然可以完全离线处理本地发票/海外收据；只有当用户主动要求同步历史审批，或已配置飞书审批连接器时才执行同步。
- 即使未连接飞书，你也可以随时调用 `approval_history_query` 检索本地已缓存的历史审批记录。

## 标准编排步骤
1. **拉取落库**：若工具列表中存在 `approval_history_sync`，调用它只读拉取历史报销审批并写入本地底库（自动记录增量游标）。若该工具未挂载，直接告知用户「当前未启用飞书审批同步，不影响本地发票核验与贴票单生成；如需开启可在设置中按需配置」。
2. **习惯提炼（冷启动学习）**：同步完成后，调用 `approval_history_query` 浏览已通过（`APPROVED`）的历史单据，提炼以下高价值规律并通过 `memory_save` 落盘：
   - 常用项目名称与出差城市对应关系（如 `project_city_map`）
   - 常见商户或消费场景的归类习惯（日常 / 差旅 / 业务招待）
   - 用户偏好的报销事由表述风格
3. **离线防重**：后续每次对账时，直接调用 `dedup_check`，系统会自动基于本地历史底库执行发票号主键与业务指纹双层查重（仅 `APPROVED` 与 `PENDING` 拦截，`REJECTED` / `CANCELED` 不拦截）。
