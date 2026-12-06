export interface RuleTemplate {
  key: string;
  label: string;
  hint: string;
  placeholder: string;
}

export interface RuleCategory {
  id: string;
  title: string;
  subtitle: string;
  items: RuleTemplate[];
}

export const RULE_CATEGORIES: RuleCategory[] = [
  {
    id: "commute_taxi",
    title: "地点锚点与加班打车",
    subtitle: "用于精准区分加班打车（日常）、差旅接驳与普通通勤/私人打车",
    items: [
      {
        key: "home_city",
        label: "常驻办公城市",
        hint: "常驻市内默认日常/招待，跨城默认差旅",
        placeholder: "如：北京",
      },
      {
        key: "office_location",
        label: "公司办公地关键词",
        hint: "滴滴行程单中出现的写字楼、园区或附近地铁站名",
        placeholder: "如：XX科技园 / XX大厦",
      },
      {
        key: "home_location",
        label: "居住地周边关键词",
        hint: "小区大致片区或附近地铁站即可，无需精确门牌",
        placeholder: "如：XX花园 / XX地铁站",
      },
      {
        key: "overtime_taxi_window",
        label: "加班打车判定时段",
        hint: "命中该时段且从公司出发回家，自动识别为加班打车",
        placeholder: "如：工作日 20:00 后、周末及法定节假日全天",
      },
    ],
  },
  {
    id: "travel_project",
    title: "出差目的地与项目映射",
    subtitle: "火车票、机票、异地酒店与异地打车自动归入对应项目",
    items: [
      {
        key: "project_city_map",
        label: "城市 / 客户地标 → 归属项目",
        hint: "支持用分号分隔多条映射，智能体自动按目的地填好归属项目",
        placeholder: "如：上海张江 → 华东交付项目；深圳南山 → 华南售前项目",
      },
    ],
  },
  {
    id: "dining_entertainment",
    title: "餐饮与业务招待规则",
    subtitle: "区分个人工作餐与客户招待，预填招待费贴票单必填项",
    items: [
      {
        key: "dining_invoice_policy",
        label: "餐饮票据归类偏好",
        hint: "说明哪些餐饮归为日常/出差餐补，哪些归为业务招待",
        placeholder: "如：客户聚餐归业务招待，个人出差简餐归差旅或日常",
      },
      {
        key: "entertainment_reason_template",
        label: "常用招待事由模板",
        hint: "填写招待费申请表时自动参考的事由表述",
        placeholder: "如：项目方案评审沟通与客户商务接待",
      },
    ],
  },
  {
    id: "company_policy",
    title: "报销制度与特殊口径",
    subtitle: "公司报销限额、海外收据汇率口径及其他财务红线",
    items: [
      {
        key: "company_policy",
        label: "报销口径与限额要求",
        hint: "如单张发票一审批、打车限额或剔除私人行程要求",
        placeholder: "如：一票一审批；工作日早高峰通勤打车不纳入报销",
      },
      {
        key: "foreign_fx_policy",
        label: "海外收据汇率折算口径",
        hint: "境外消费无国内税号时的折算与入账偏好",
        placeholder: "如：优先按信用卡人民币入账金额，无账单则按消费日牌价折算",
      },
    ],
  },
];

export const ALL_RULE_LABELS: Record<string, string> = Object.fromEntries(
  RULE_CATEGORIES.flatMap((c) => c.items.map((item) => [item.key, item.label])),
);

export function labelForHabitKey(key: string): string {
  const exact = ALL_RULE_LABELS[key];
  if (exact) return exact;
  const k = key.toLowerCase();
  if (k.startsWith("travel_") || k.includes("trip")) return "出差与项目习惯";
  if (k.startsWith("client_") || k.includes("visit")) return "客户拜访习惯";
  if (k.includes("overtime") || k.includes("taxi")) return "加班打车习惯";
  if (k.includes("dining") || k.includes("entertain")) return "餐饮与招待习惯";
  if (k.includes("commute") || k.includes("metro")) return "市内交通习惯";
  return "个人报销记忆";
}
