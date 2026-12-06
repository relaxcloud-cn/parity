import type { TimelineItem } from "../types/agui";

export type ToolTimelineItem = Extract<TimelineItem, { kind: "tool" }>;

export const TOOL_LABELS: Record<string, string> = {
  mail_list_accounts: "查看已连接邮箱",
  mail_search: "检索邮箱发票",
  mail_read: "读取邮件与附件",
  dedup_check: "核验重复报销记录",
  fx_convert: "查询实时汇率并折算",
  ledger_query: "查询本地台账",
  ledger_upsert: "登记票据台账",
  substitute_pair: "绑定替票冲抵",
  approval_history_query: "检索历史审批台账",
  approval_history_sync: "同步历史审批台账",
  approval_template_inspect: "读取飞书审批模板",
  inspect_file: "解析票据明细",
  read_artifact: "读取完整票据长文本",
  fetch_url: "获取电子发票文件",
  render_print_packet: "生成报销贴票单",
  approval_submit: "组装报销审批单",
  memory_save: "记住报销习惯",
  propose_habit_changes: "生成习惯调整确认卡",
  save_habit: "更新报销习惯",
  delete_habit: "删除报销习惯",
  dismiss_suggestion: "忽略待确认建议",
  config_get: "读取报销档案配置",
  config_update: "保存报销档案配置",
  load_skill: "按需加载专业核验剧本",
  run_skill_script: "运行确定性核验脚本",
  ocr_image: "识别票据图片文字",
  web_search: "查证公开地标与企业地址",
  show_card: "生成核验确认项",
};

const SKILL_LABELS: Record<string, string> = {
  "reconcile-and-pack": "全量对账与打包",
  "railway-12306": "12306 铁路客票",
  "ride-hailing-pairing": "网约车行程单配对",
  "foreign-receipts": "海外收据报销",
  "reimbursement-sheets": "贴票单排版规范",
  "cloud-invoice-links": "云端发票短链",
  "approval-history-bootstrap": "历史审批初始化",
  "batch-kickoff": "新批次范围核验",
};

function strArg(args: Record<string, unknown>, key: string): string {
  const val = args[key];
  return typeof val === "string" ? val.trim() : "";
}

function fileBasename(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] ?? path;
}

function summarizeMailSearch(args: Record<string, unknown>): string | undefined {
  const folder = strArg(args, "folder");
  const after = strArg(args, "received_after");
  const before = strArg(args, "received_before");
  const range = after && before ? `${after} ~ ${before}` : after || before;
  const parts = [folder, range].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function summarizeFetchUrl(args: Record<string, unknown>): string | undefined {
  const raw = strArg(args, "url");
  if (!raw) return undefined;
  try {
    return new URL(raw).hostname;
  } catch {
    return undefined;
  }
}

const ARG_SUMMARIZERS: Record<string, (args: Record<string, unknown>) => string | undefined> = {
  load_skill: (args) => {
    const name = strArg(args, "name");
    const refDoc = strArg(args, "reference");
    const label = name ? (SKILL_LABELS[name] ?? name) : "";
    if (label && refDoc) return `${label} · ${fileBasename(refDoc)}`;
    return label || undefined;
  },
  run_skill_script: (args) => {
    const skill = strArg(args, "skill");
    const script = strArg(args, "script");
    const label = skill ? (SKILL_LABELS[skill] ?? skill) : "";
    const parts = [label, script ? fileBasename(script) : ""].filter(Boolean);
    return parts.length > 0 ? parts.join(" · ") : undefined;
  },
  mail_search: summarizeMailSearch,
  inspect_file: (args) => {
    const path = strArg(args, "path");
    return path ? fileBasename(path) : undefined;
  },
  ocr_image: (args) => {
    const path = strArg(args, "path");
    return path ? fileBasename(path) : undefined;
  },
  ledger_upsert: (args) => strArg(args, "seller_name") || undefined,
  render_print_packet: (args) =>
    strArg(args, "output_dir") || strArg(args, "report_date") || undefined,
  fetch_url: summarizeFetchUrl,
  web_search: (args) => strArg(args, "query") || undefined,
};

export function summarizeToolArgs(
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  const fn = ARG_SUMMARIZERS[toolName];
  return fn ? fn(args) : undefined;
}

export type GroupedTimelineEntry =
  | { kind: "item"; item: Exclude<TimelineItem, { kind: "tool" }> }
  | { kind: "activity"; id: string; tools: ToolTimelineItem[] };

export function groupTimelineItems(timeline: TimelineItem[]): GroupedTimelineEntry[] {
  const result: GroupedTimelineEntry[] = [];
  for (const item of timeline) {
    if (item.kind === "tool") {
      const prev = result[result.length - 1];
      if (prev && prev.kind === "activity") {
        prev.tools.push(item);
      } else {
        result.push({ kind: "activity", id: `act_${item.id}`, tools: [item] });
      }
    } else {
      result.push({ kind: "item", item });
    }
  }
  return result;
}
