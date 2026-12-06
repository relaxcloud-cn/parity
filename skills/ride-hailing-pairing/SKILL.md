---
name: ride-hailing-pairing
description: "Use when handling ride-hailing invoices and itineraries (Didi, Amap/Gaode, T3, Caocao) that require invoice-to-itinerary pairing or route extraction. Do not use for rail tickets, hotel bills, or foreign receipts."
---

# Ride-Hailing Pairing

## 执行步骤
1. **强制配对**：同一封邮件或同日同金额的「电子发票 PDF」与「行程单 PDF」必须绑定为同一笔费用，`taxi_meta.itinerary_pdf_path` 写入对应行程单路径。
2. **写明详细行程**：日常/差旅报销明细必须从行程单提取「起点 → 终点」（合并多笔时写明笔数、日期区间与代表起终点），不可只写「打车费」。
3. **缺行程单处理**：若仅有发票无行程单，主动提醒用户补传或按需检索对应行程单。
4. **地标归属与差旅/加班区分**：遇到陌生写字楼、产业园、企业大厦或商户，不确定其所在城市或所属客户企业时，可调用 `web_search`（仅传公开地标或企业简称，严禁传金额、发票号、人名）查证后再归类为异地差旅接驳、本地加班打车或业务招待。
5. **多平台与合并开票细则**：遇到高德聚合拆票、T3/曹操行程单或多笔合并开票时，调用 `load_skill(name="ride-hailing-pairing", reference="platforms.md")` 读取 `references/platforms.md`。
