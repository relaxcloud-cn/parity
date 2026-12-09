---
name: railway-12306
description: "Use when parsing or deduplicating 12306 railway e-tickets (OFD/PDF), checking 180-day reissued tickets, or inferring business trip windows from round-trip train dates. Do not use for flights or ride-hailing."
---

# Railway 12306 Handling

1. **OFD 优先**：同一封邮件同时包含 OFD 与 PDF 时，优先解析 OFD 内嵌标准税务 XML（100% 精准）。
2. **切勿按邮件时间判重**：铁路客票支持乘车后 180 天内补开，必须按 `乘车日期 + 车次 + 起终点 + 票价` 业务指纹与历史审批对账。
3. **车站城市与车次核验**：遇到非同名枢纽站（如「虹桥」「虎门」「清河」「坪山」「新塘」「武昌」）或需核对车次始发终到城市时，调用内置工具 `rail_route_lookup(station, train_code, date)` 快速解析标准城市归属，再对照 `<memory>` 中的 `home_city` 与 `project_city_map` 归类。
4. **出差窗口推理**：结合同项目往返车票日期推算出差区间，将落在该区间内的往返高铁站打车、目的地交通与住宿一并归入对应差旅项目。
