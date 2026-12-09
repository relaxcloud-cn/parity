---
name: feishu-approval-splitting
description: 当用户准备向飞书提交费用报销审批，或需要将多张不同科目/不同客户项目的票据拆分填单时调用。强制先获取飞书审批模板真实定义，由 Agent 智能拆单填报并通过 AG-UI approval_confirm 卡片呈现多单叠卡预览。
requires: feishu_approval
---

# 飞书报销模板驱动拆单与 AG-UI 预览剧本

## 标准执行步骤

1. **先查事实与模板（绝不凭空编造）**：
   - 调用 `ledger_query`（status=`confirmed`）获取当前批次所有已确认待报销票据（含 `id`、日期、商户、金额、`expense_type`、`description`、`project_name`）。
   - 调用 `approval_template_inspect` 获取公司真实飞书审批模板定义（`approval_name` 和 `form_json`，含每个主控件 `id`/`name`/`type`/`option` 和 `fieldList` 子列结构与 `option`）。
   - 如有需要，调用 `approval_history_query` 参考用户历史报销的填报风格与客户简称习惯。

2. **严格遵守公司拆单与填报细则**：
   - **项目类型严格分单**：费用属于什么项目类型就选什么选项；**不同项目类型必须分开提交**，不可为省事混为一类。
   - **报销类型严格分单**：什么费用就选什么选项；**不同报销类型必须分开提交**，不可混为一类或随意选「其他」。
     - 特别注意：**招待费仅限与外部客户相关**，其余内部/部门聚餐等按**餐费**提交。
     - 票据入账时应同步把精确的模板选项写入 `expense_type`，详细背景写入 `description`。
   - **报销事由必须写清、多事项逐行分开**：
     - 结合 `<memory>` 中的客户/项目习惯写出具体客户或项目名称（严禁笼统泛写「拜访客户」或残留「疑似/存疑/待确认」等核验措辞）。
     - 若同一「项目类型 + 报销类型」审批单下包含多个事项，必须在「报销事由」中**逐行分开写清每个事项**（例如每行一条：`项目A交付` / `客户B交流`）。
   - **费用明细（`fieldList`）按实际逐笔填写**：
     - `最终服务客户`：费用属于哪个客户按实际填写；无外部客户（内部加班打车、通用工具订阅等）填 `无`（或模板对应空值选项）。
     - `单笔费用类型`、`费用日期`、`金额`：按实际逐笔填写；**若同一客户产生多笔不同类型费用，必须添加多条「费用明细」分开按实际填写**。
   - **附件合规要求**：
     - 有发票：必须上传完整发票原件；
     - 无发票：必须上传完整付款截图；
     - **餐费和交通费**：除发票外，需额外上传**消费单 / 行程单**。

3. **通过 AG-UI `show_card(card_type="approval_confirm")` 呈现多单叠卡预览**：
   必须使用 `packets` 数组结构，每张待提审批单对应一个元素，严格保留飞书模板的真实控件 `id`、`widgetType`、`options` 与 `childOptions`：

   ```json
   {
     "approvalName": "费用报销",
     "packets": [
       {
         "label": "交通费 · 项目类型A",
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
             "value": "项目A交付\n客户B项目交流",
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
                 { "id": "<子列id>", "name": "最终服务客户", "type": "input", "value": "客户B" },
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
