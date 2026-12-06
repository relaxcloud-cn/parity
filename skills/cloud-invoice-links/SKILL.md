---
name: cloud-invoice-links
description: "Use when an email contains no PDF/OFD attachment and instead provides a whitelisted cloud invoice link (Nuonuo, Baiwang, etc.) requiring fetch_url and SPA fallback guidance. Do not use when local files or direct attachments are already available."
requires: feishu_mail
---

# Cloud Invoice Links Handling

1. **优先读取 `whitelisted_links`**：从 `mail_read` 返回的白名单短链中选择发票链接，调用 `fetch_url`。
2. **禁止盲猜内部 API 路径**：若 `fetch_url` 返回的是前端 JS SPA 着陆页（`saved_path` 为空且 `discovered_links` 中无直接 `.pdf`/`.ofd` 链接），**最多尝试 1 次** `discovered_links` 中的直接下载链接；若仍拿不到 PDF/OFD，**立即停止猜测 URL**（避免空耗步数），向用户明确展示短链地址并引导手动下载拖入或使用浏览器打开。
3. **保留邮件元数据**：即使短链需人工补传，仍可先记录邮件主题中的销方名称与发票号，防止漏票。
