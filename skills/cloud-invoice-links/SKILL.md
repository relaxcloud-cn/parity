---
name: cloud-invoice-links
description: "Use when an email contains no PDF/OFD attachment and instead provides a whitelisted cloud invoice link (Nuonuo, Baiwang, etc.) requiring fetch_url and SPA fallback guidance. Do not use when local files or direct attachments are already available."
requires: feishu_mail
---

# Cloud Invoice Links Handling

1. **优先调用 `fetch_url` 自动抓取**：从 `mail_read` 返回的 `whitelisted_links` 中选择发票链接调用 `fetch_url`。该工具已内置**无头浏览器 SPA 自动渲染与白名单 PDF/OFD 下载**；若返回的 `saved_path` 不为空，直接调用 `parse_invoice` 解析并走标准防重入账流程。
2. **遇到验证码或动态下载按钮时立即停止并保留短链**：
   - 若 `fetch_url` 返回 `needs_manual_download: true`（例如触发人机校验、安全验证，或需点击页面按钮触发下载），**严禁盲猜 API 或反复重试**；
   - 立即将票据以 `status: "needs_input"`、`source_ref: <final_url>`（必须保留完整 `https://...` 下载链接）通过 `ledger_upsert` 登记入账，保留邮件主题或渲染预览中已知的销方名称、发票号码与日期（避免误判为已排除重复）；
   - 向用户简洁说明该云端票据需在窗口中点击下载，引导在右侧票据详情点击「打开下载页」下载后直接上传替换（桌面端将自动拦截下载并入账）。
