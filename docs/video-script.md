# Parity（对数）演示素材与分镜说明

本文档描述 **README 与演示录屏实际使用的素材**：脱敏数据集、素材清单与分镜。仓库中保留的媒体产物为 `docs/assets/parity-demo.webp`（真实 P5R 主题工作台录屏，WebP 动图）与一组静态截图；早期那份 1080p 合成宣传片（`output/parity-intro-1080p.mp4`）已停止维护并从导航中移除，本文档改为与当前素材一一对应。

> **脱敏承诺**：所有演示数据均为 **100% 虚拟数据**，不包含任何真实姓名、公司抬头、税号、真实发票、真实地址或真实行程。截图中的商户、项目、客户一律使用「示例 …」占位。

---

## 一、素材清单

| 素材 | 文件 | 用途 | 主题 / 模式 |
|---|---|---|---|
| 三栏工作台录屏 | `docs/assets/parity-demo.webp` | README 首屏动图 | P5R 怪盗红黑 · 深色 |
| 待报销票夹 | `docs/assets/parity-inbox-light.webp` | README 能力矩阵 | Apple HIG 晴空经典 · 浅色 |
| 待报销票夹 | `docs/assets/parity-inbox-p5r.webp` | README 双主题对比 | P5R 怪盗红黑 · 深色 |
| 报销记忆 | `docs/assets/parity-habit-memory.webp` | README 能力矩阵 | Apple HIG 晴空经典 · 浅色 |
| MCP 扩展市场 | `docs/assets/parity-mcp-market.webp` | README 能力矩阵 | Apple HIG 晴空经典 · 浅色 |
| 外观与主题 | `docs/assets/parity-themes.webp` | README 主题矩阵 | 浅色模式下的主题选择面板 |
| 品牌标识 | `docs/assets/parity-logo.svg` | README / 文档页眉 | 与 `apps/desktop/src/components/BrandLogo.tsx` 同源 |

---

## 二、脱敏演示数据集

截图与录屏统一使用下列占位值，与 `config/rules.example.yaml` 保持一致：

| 字段 | 演示占位值 |
|---|---|
| 报销人 | `张三`（技术部 · 工程师） |
| 购方抬头 | `示例科技有限公司` |
| 纳税人识别号 | `91110000XXXXXXXXXX` |
| 批次 | `示例项目甲 11月出差报销` |
| 铁路客票 | `示例铁路客票中心`，G1234，`示例城 → 示例城B`，`¥553.00` |
| 网约车 | `示例出行服务`，含行程单元数据，`¥38.60` |
| 餐饮（待补事由） | `示例餐饮酒楼`，`¥268.00` |
| 办公用品 | `示例办公用品`，`¥129.90` |
| 海外收据 | `Example Cloud SaaS Ltd.`，`USD 49.00` 折算 `¥359.00` |
| 替票 | `示例连锁超市`，`¥68.50` |
| 待补票（无票支出） | `示例停车场`，`¥15.00` |
| 报销记忆 | 常驻城市 / 办公地 / 加班打车政策 / 外币口径各 1 条 |

> 截图中的账单与附件均为占位路径，**不指向任何真实发票文件**；素材目录 `docs/assets/` 只保存渲染好的图片，不保存票据原件。

---

## 三、录屏分镜（P5R 三栏工作台）

`parity-demo.webp` 为真实桌面端录屏，完整演示下面这条闭环：

1. **左栏 · 票据清单**：展示已入账票据的状态标签（差旅 / 招待 / 日常）、疑似重复标记（黄色「疑似重复」角标）与金额合计；
2. **中栏 · 智能核验助手**：以 AG-UI 卡片替代长篇对话，包含「核对疑似重复项」与「一键确认全部待核验」两张可点确认卡；
3. **右栏 · 票据操作**：费用类型（日常 / 差旅 / 招待）、核验状态、费用类型与报销项目、详细事由，以及底部「标记本批次已报销」与「配置飞书模板」两个出口；
4. **底部 · 一键交付**：预填与打印贴票单、生成贴票单与打印包。

录制要点：全程使用 P5R 主题 + 深色模式；鼠标悬停在可点卡片上时留出高亮帧，便于访客一眼看出「这是一张可以点的卡片」。

---

## 四、重新生成素材

静态截图通过桌面端 Web 运行时渲染（`bun run dev` + 本地后端 `invoice-cli serve`），主题通过 URL 参数切换：

```text
?theme=classic|graphite|warm|sage|p5r
?mode=light|dark|system
```

截图前请使用**脱敏的示例账本**（`config/rules.example.yaml` + 全「示例 …」占位票据），并确认 `.env`、`config/rules.yaml`、`data/` 未被提交；`just check-privacy` 会对提交内容做二次拦截。
