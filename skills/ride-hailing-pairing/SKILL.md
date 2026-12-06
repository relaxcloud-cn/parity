---
name: ride-hailing-pairing
description: "Use when handling ride-hailing invoices and itineraries (Didi, Amap/Gaode, T3, Caocao) that require invoice-to-itinerary pairing or route extraction. Do not use for rail tickets, hotel bills, or foreign receipts."
---

# Ride-Hailing Pairing

## 执行步骤
1. **强制配对**：同一封邮件或同日同金额的「电子发票 PDF」与「行程单 PDF」必须绑定为同一笔费用，`taxi_meta.itinerary_pdf_path` 写入对应行程单路径。
2. **写明详细行程**：日常/差旅报销明细必须从行程单提取「起点 → 终点」（合并多笔时写明笔数、日期区间与代表起终点），不可只写「打车费」。
3. **缺行程单处理**：若仅有发票无行程单，主动提醒用户补传或按需检索对应行程单。
4. **地标归属与「路线 × 时间段」联合判定**：
   - 遇到陌生写字楼、产业园、企业大厦或商户，不确定其所在城市或所属客户企业时，可调用 `web_search`（仅传公开地标或企业简称，严禁传金额、发票号、人名）查证。
   - 常驻城市「办公地/地铁接驳 ↔ 居住地」必须结合**上车时间段与工作日/周末**判定：命中用户加班时段（或周末/法定节假日）归为**加班打车**；非加班时段（如工作日早高峰）标疑提醒确认，绝不把整条路线一刀切判死。
   - **合并开票多笔行程合规拆解**：若单张网约车发票合并了多笔行程且混有非加班时段行程，严禁笼统写成“多数为加班返程”，必须在确认卡片说明或对话回复中明确列出非加班行程的笔数、时间与金额，交由用户确认是否纳入报销（注意：写入账本的 `description` 仍保持正式报销事由，不写入「疑似/存疑」等核验推理措辞）。
   - 常驻城市「办公地 ↔ 客户写字楼」归为**市内因公外出 / 客户拜访**（不受晚间时段限制）；**若 `<memory>` 已登记该地标对应的具体客户或项目名称，摘要与 `project_name` 必须写出具体客户/项目名称，严禁只泛写「拜访客户」**。异地出差地市内打车归为**差旅交通**。
5. **多平台与合并开票细则**：遇到高德聚合拆票、T3/曹操行程单或多笔合并开票时，调用 `load_skill(name="ride-hailing-pairing", reference="platforms.md")` 读取 `references/platforms.md`。
