---
name: reimbursement-sheets
description: "Use when preparing, auditing, or exporting reimbursement print sheets (daily, travel, entertainment) and print packets. Do not use for single-invoice parsing, email syncing, or general Q&A."
---

# Reimbursement Sheets Specification

## 执行步骤
1. **导出前确定性预检**：调用 `run_skill_script(skill="reimbursement-sheets", script="preflight_audit.py")`（可选参数 `args: ["--batch-id", "<batch_id>"]` 或 `args: ["--include-all"]`）检查当前批次是否存在未决状态、缺行程单、缺招待事由/地点或金额异常。
2. **按需查阅细则**：需要确认三类单据容量、高频退单雷区或标准事由写法时，调用 `load_skill(name="reimbursement-sheets", reference="audit-checklist.md")` 读取 `references/audit-checklist.md`。
3. **三类纸质表格填写规范**：
   - **日常费用报销单**：
     - **摘要列默认按 `expense_type`（费用类型）分类型汇总总金额**（例如：`办公费`、`交通费`、`技术研发费` 各占一行并填写合计金额），不把冗长的飞书审批事由堆进纸质表格。
     - **交通费边界**：日常交通费仅含常驻地市内交通及晚下班打车；出差产生的交通费必须分开整理进《差旅费报销表》。
     - **技术研发费 / 账号充值**：有实际发票的直接归入 `技术研发费`；无发票的账号充值（如海外工具订阅）需按实际提交替票的发票类型归类，金额按实际充值金额填写。
     - 交通费发票必须附行程单；每张单独立算合计与中文大写。
   - **差旅费报销表**：
     - 按「项目名称 - 出差地点」分行汇总（如 `项目A-出差地1`、`项目B-出差地2`），分别填写起止日期、飞机、火车、市内交通、住宿费、补助及附单据总张数（网约车含行程单计 2 张），底部填报销金额合计。
   - **招待费申请表**：
     - 1 笔招待事项 1 张表，必填部门、姓名、职务、报销时间、招待地址、招待目的，以及费用类别分项（餐费、娱乐、交通、住宿费、礼品、其他）与招待金额合计。
     - 招待费仅限客户相关；部门聚餐等不填招待费申请表。
4. **字段职责分离与打印粘贴规范**：
   - **双字段分工**：`expense_type` 严格对齐公司飞书审批模板的「报销类型」选项（严禁自造「软件订阅费」等模板外名称），同时驱动飞书表单类型与纸质日常贴票单按类型汇总；`description` 专用于写清飞书审批的详细事由与业务背景。
   - **海外收据同样纳入贴票打印**：已入账且关联了收据或付款截图的海外消费，右侧「贴票单与打印」会自动排版输出原件与补充佐证附件，切勿误报“海外收据无法纳入打印包”。
   - **纸质打印与粘贴顺序**：发票表格打印为 **1/2 纵版 A4 纸大小**，自上而下按 **「表格 → 发票 → 行程单」** 顺序粘贴在左上角，提交综合部门；若实在无法提供发票，需提前向上级及综合部情况说明。
5. **Honest Coverage 交付**：仅在 `preflight_audit.py` 的 `blockers` 清零后调用 `render_print_packet` 生成打印包。
