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
  read_artifact: "读取完整票据内容",
  fetch_url: "获取电子发票文件",
  render_print_packet: "生成报销贴票单",
  approval_submit: "组装报销审批单",
  approval_reopen: "撤回并重开审批单",
  memory_save: "提交报销记忆建议",
  propose_habit_changes: "生成规则变更确认单",
  save_habit: "更新报销记忆",
  delete_habit: "删除报销记忆",
  dismiss_suggestion: "忽略规则建议",
  config_get: "读取报销档案配置",
  config_update: "保存报销档案配置",
  load_skill: "加载核验规则",
  run_skill_script: "执行自动化核验程序",
  ocr_image: "识别票据图片文字",
  web_search: "核验商户与地标信息",
  codemode: "批量并发核验",
  show_card: "生成确认单",
};

const TOOL_STAGE_MAP: Record<string, string> = {
  mail_list_accounts: "检索票据",
  mail_search: "检索票据",
  mail_read: "检索票据",
  fetch_url: "检索票据",
  inspect_file: "解析原件",
  read_artifact: "解析原件",
  ocr_image: "解析原件",
  dedup_check: "防重核验",
  approval_history_query: "防重核验",
  approval_history_sync: "防重核验",
  fx_convert: "商户与汇率核验",
  web_search: "商户与汇率核验",
  ledger_query: "台账入账",
  ledger_upsert: "台账入账",
  substitute_pair: "台账入账",
  render_print_packet: "生成报销单据",
  approval_submit: "生成报销单据",
  approval_reopen: "撤回审批单",
  approval_template_inspect: "生成报销单据",
  show_card: "生成确认单",
  memory_save: "提交记忆建议",
  propose_habit_changes: "更新报销记忆",
  save_habit: "更新报销记忆",
  delete_habit: "更新报销记忆",
  dismiss_suggestion: "更新报销记忆",
};

export function summarizeBusinessStages(tools: ToolTimelineItem[]): string[] {
  const stages: string[] = [];
  for (const t of tools) {
    const s = TOOL_STAGE_MAP[t.toolName];
    if (s && !stages.includes(s)) stages.push(s);
  }
  if (stages.length === 0) {
    for (const t of tools) {
      const fallback = TOOL_LABELS[t.toolName] ?? "票据处理";
      if (!stages.includes(fallback)) stages.push(fallback);
    }
  }
  return stages;
}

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
  | { kind: "activity"; id: string; tools: ToolTimelineItem[]; thoughts: string[] };

function isIntermediateAssistantThought(timeline: TimelineItem[], idx: number): boolean {
  const item = timeline[idx];
  if (!item || item.kind !== "assistant" || item.streaming) return false;
  for (let j = idx + 1; j < timeline.length; j += 1) {
    const next = timeline[j];
    if (!next || next.kind === "user" || next.kind === "card") return false;
    if (next.kind === "tool") {
      return next.toolName !== "show_card";
    }
  }
  return false;
}

function pushActivityEntry(
  result: GroupedTimelineEntry[],
  id: string,
  tool?: ToolTimelineItem,
  thought?: string,
) {
  const prev = result[result.length - 1];
  if (prev && prev.kind === "activity") {
    if (tool) prev.tools.push(tool);
    if (thought) prev.thoughts.push(thought);
    return;
  }
  result.push({
    kind: "activity",
    id,
    tools: tool ? [tool] : [],
    thoughts: thought ? [thought] : [],
  });
}

export function groupTimelineItems(timeline: TimelineItem[]): GroupedTimelineEntry[] {
  const result: GroupedTimelineEntry[] = [];
  for (let idx = 0; idx < timeline.length; idx += 1) {
    const item = timeline[idx];
    if (!item) continue;
    if (item.kind === "tool") {
      pushActivityEntry(result, `act_${item.id}`, item);
    } else if (item.kind === "assistant" && isIntermediateAssistantThought(timeline, idx)) {
      const trimmed = item.text.trim();
      if (trimmed) {
        pushActivityEntry(result, `act_${item.id}`, undefined, trimmed);
      }
    } else {
      result.push({ kind: "item", item });
    }
  }
  return result;
}
