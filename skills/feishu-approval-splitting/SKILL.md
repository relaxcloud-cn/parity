---
name: feishu-approval-splitting
description: 当用户准备向飞书提交费用报销审批，或需要将多张不同科目/不同客户项目的票据拆分填单时调用。强制先获取飞书审批模板真实定义，由 Agent 智能拆单填报并通过 AG-UI approval_confirm 卡片呈现多单叠卡预览。
requires: feishu_approval
---

# 飞书报销模板驱动拆单与 AG-UI 预览剧本

## 标准执行步骤

1. **先查事实与模板（绝不凭空编造）**：
   - 调用 `ledger_query`（status=`confirmed`）获取当前批次所有已确认待报销票据（含 `id`、日期、商户、金额、摘要、`project_name`）。
   - 调用 `approval_template_inspect` 获取公司真实飞书审批模板定义（`approval_name` 和 `form_json`，含每个主控件 `id`/`name`/`type`/`option` 和 `fieldList` 子列结构与 `option`）。
   - 如有需要，调用 `approval_history_query` 参考用户历史报销的填报风格与客户简称习惯。

2. **结合模板与个人习惯智能拆单**：
   - 飞书报销单主表单通常包含单选的「报销类型」（如交通费、餐费、住宿费、其他）与「项目类型」。
   - **不同费用科目不得混在同一单**：打车/铁路/机票（交通费）、餐饮（餐费）、住宿（住宿费）、软件/工具订阅或办公采购（其他）应拆成不同审批单。
   - **不同外部服务客户/项目独立成单**：有明确外部服务客户的票据按客户归组；内部日常加班打车或通用工具订阅的「最终服务客户」填 `无`（或模板中对应的空值选项），绝不编造模板外词汇。
   - **报销事由**必须对照 `<memory>` 中的客户/项目习惯写出具体客户或项目名称（严禁笼统泛写「拜访客户」），简洁自然地概括本单日期范围、用途、笔数与外币汇率说明（如适用），严禁残留「疑似/存疑/待确认」等核验措辞。

3. **通过 AG-UI `show_card(card_type="approval_confirm")` 呈现多单叠卡预览**：
   必须使用 `packets` 数组结构，每张待提审批单对应一个元素，严格保留飞书模板的真实控件 `id`、`widgetType`、`options` 与 `childOptions`：

   ```json
   {
     "approvalName": "费用报销",
     "packets": [
       {
         "label": "交通费 · 无",
         "dateRange": "2026-10-12 ~ 2026-12-05",
         "invoiceIds": ["<真实发票UUID>"],
         "items": [
           { "id": "<真实发票UUID>", "title": "2026-12-05 商户 · 简短用途", "amountYuan": "477.50" }
         ],
         "fields": [
           {
             "id": "<模板控件id>",
             "name": "项目类型",
             "widgetType": "radioV2",
             "value": "<从模板option中选择>",
             "options": ["<模板option列表>"],
             "editable": true
           },
           {
             "id": "<模板控件id>",
             "name": "报销类型",
             "widgetType": "radioV2",
             "value": "交通费",
             "options": ["<模板option列表>"],
             "editable": true
           },
           {
             "id": "<模板控件id>",
             "name": "报销事由",
             "widgetType": "textarea",
             "value": "简洁自然的报销事由",
             "editable": true
           },
           {
             "id": "<模板fieldList控件id>",
             "name": "费用明细",
             "widgetType": "fieldList",
             "editable": true,
             "childOptions": {
               "<子列id>": ["无", "..."]
             },
             "value": [
               [
                 { "id": "<子列id>", "name": "最终服务客户", "type": "input", "value": "无" },
                 { "id": "<子列id>", "name": "单笔费用类型", "type": "radioV2", "value": "交通费" },
                 { "id": "<子列id>", "name": "费用日期", "type": "date", "value": "2026-12-05" },
                 { "id": "<子列id>", "name": "金额", "type": "amount", "value": "477.50" }
               ]
             ]
           }
         ]
       }
     ]
   }
   ```

4. **安全红线**：
   - 每笔金额必须精确取自 `ledger_query` 返回的原始金额，禁止自行四舍五入或估算。
   - 若某笔票据归属客户不明确，可在卡片里先填合理默认值并在回复中提醒用户微调，或先向用户确认。
   - 严禁跳过 `show_card(card_type="approval_confirm")` 直接调用 `approval_submit`。
