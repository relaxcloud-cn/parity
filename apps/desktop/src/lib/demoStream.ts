import type { AgUiEvent, CardAction, InvoiceRow } from "../types/agui";

export const INITIAL_DEMO_INVOICES: InvoiceRow[] = [
  {
    id: "inv-01",
    serviceDate: "2026-10-12",
    vendor: "12306 铁路客票",
    description: "G1234 示例常驻站 → 示例目的地A（11月补开票）",
    amountYuan: "56.00",
    category: "travel",
    projectName: "示例项目甲",
    status: "duplicate_suspected",
    invoiceNumber: "26112000000099999999",
  },
  {
    id: "inv-02",
    serviceDate: "2026-11-12",
    vendor: "示例餐饮酒楼",
    description: "*餐饮服务*餐费（缺少招待地址与目的）",
    amountYuan: "320.00",
    category: "entertainment",
    status: "needs_input",
    invoiceNumber: "26112000000066666666",
  },
  {
    id: "inv-03",
    serviceDate: "2026-11-14",
    vendor: "示例出行（网约车）",
    description: "公司 → 示例高铁站（已配对行程单）",
    amountYuan: "42.50",
    category: "daily",
    status: "confirmed",
    invoiceNumber: "26112000000055555555",
    hasItinerary: true,
  },
  {
    id: "inv-04",
    serviceDate: "2026-11-18",
    vendor: "12306 铁路客票",
    description: "C2701 示例常驻站 → 示例目的地A（往返）",
    amountYuan: "112.00",
    category: "travel",
    projectName: "示例项目甲",
    status: "confirmed",
    invoiceNumber: "26112000000077777777",
  },
];

export function buildInitialDemoEvents(prompt: string): AgUiEvent[] {
  return [
    { type: "RUN_STARTED", run_id: "run_demo_01", thread_id: "thread_demo_01" },
    { type: "TOOL_CALL_START", tool_call_id: "tc_1", tool_name: "mail_search" },
    { type: "TOOL_CALL_END", tool_call_id: "tc_1" },
    { type: "TOOL_CALL_START", tool_call_id: "tc_2", tool_name: "dedup_check" },
    { type: "TOOL_CALL_END", tool_call_id: "tc_2" },
    {
      type: "TEXT_MESSAGE_CONTENT",
      message_id: "msg_demo_1",
      delta: `已按「${prompt}」扫描并核对 4 张发票：2 张已自动确认，2 张需点击卡片拍板。`,
    },
    {
      type: "INTERACTIVE_CARD",
      card: {
        card_id: "card_dup_01",
        tool_call_id: "tc_card_dup",
        card_type: "duplicate_alert",
        title: "撞库预警：疑似 180 天补开票重复",
        payload: {
          invoiceId: "inv-01",
          candidateDate: "2026-10-12",
          candidateSummary: "G1234 示例常驻站 → 示例目的地A · ¥56.00",
          matchedApprovalId: "APPR-202610-0088",
          matchedTitle: "10月差旅费报销（已通过）",
          matchedReason: "乘车日期、车次、起终点与金额完全一致",
        },
      },
    },
    {
      type: "INTERACTIVE_CARD",
      card: {
        card_id: "card_cls_01",
        tool_call_id: "tc_card_cls",
        card_type: "classify_confirm",
        title: "分类与招待信息补全",
        payload: {
          invoiceId: "inv-02",
          date: "2026-11-12",
          vendor: "示例餐饮酒楼",
          amountYuan: "320.00",
          suggestedCategory: "entertainment",
        },
      },
    },
  ];
}

export function buildFollowupDemoEvents(action: CardAction): AgUiEvent[] {
  if (action.card_id === "card_cls_01") {
    return [
      {
        type: "TEXT_MESSAGE_CONTENT",
        message_id: `msg_${action.card_id}`,
        delta: "全部待决发票已确认，贴票单与打印包已就绪。",
      },
      {
        type: "INTERACTIVE_CARD",
        card: {
          card_id: "card_print_01",
          tool_call_id: "tc_card_print",
          card_type: "print_packet",
          title: "贴票单与打印包就绪",
          payload: {
            dailyCount: 1,
            travelCount: 1,
            entertainmentCount: 1,
            totalYuan: "474.50",
          },
        },
      },
      {
        type: "INTERACTIVE_CARD",
        card: {
          card_id: "card_appr_01",
          tool_call_id: "tc_card_appr",
          card_type: "approval_confirm",
          title: "外部报销审批 Dry-Run 确认",
          payload: {
            items: [
              { id: "inv-03", title: "日常交通报销（含行程单）", amountYuan: "42.50" },
              { id: "inv-04", title: "示例项目甲 差旅报销", amountYuan: "112.00" },
              { id: "inv-02", title: "客户招待费报销", amountYuan: "320.00" },
            ],
            totalYuan: "474.50",
          },
        },
      },
    ];
  }

  if (action.card_id === "card_appr_01" && action.action === "approve_submit") {
    return [
      {
        type: "TEXT_MESSAGE_CONTENT",
        message_id: "msg_submitted",
        delta: "已通过一次性确认令牌提交 3 笔审批并回写账本单号。",
      },
      { type: "RUN_FINISHED", run_id: "run_demo_01" },
    ];
  }

  return [
    {
      type: "TEXT_MESSAGE_CONTENT",
      message_id: `msg_ack_${action.card_id}`,
      delta: "已更新本地账本并记录决策依据。",
    },
  ];
}
