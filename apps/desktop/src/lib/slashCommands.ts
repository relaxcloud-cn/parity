import type { InvoiceRow } from "../types/agui";

export type SlashLocalAction = "new_session" | "compact_session" | "export_csv";

export interface SlashCommand {
  command: string;
  aliases: string[];
  label: string;
  description: string;
  action: SlashLocalAction;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    command: "/新建",
    aliases: ["new", "新批次"],
    label: "新建核验批次",
    description: "开启一个全新的报销核验批次",
    action: "new_session",
  },
  {
    command: "/精简",
    aliases: ["compact", "压缩", "整理"],
    label: "精简对话记录",
    description: "保留已核验票据与关键结论，压缩历史对话以释放容量",
    action: "compact_session",
  },
  {
    command: "/导出",
    aliases: ["export", "csv", "明细"],
    label: "导出当前批次明细",
    description: "将当前批次已识别的票据台账导出为 CSV 表格",
    action: "export_csv",
  },
];

export function filterSlashCommands(rawInput: string): SlashCommand[] {
  const trimmed = rawInput.trimStart();
  if (!trimmed.startsWith("/") || trimmed.includes(" ")) {
    return [];
  }
  const query = trimmed.slice(1).toLowerCase();
  if (!query) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.command.slice(1).toLowerCase().includes(query) ||
      cmd.label.toLowerCase().includes(query) ||
      cmd.aliases.some((a) => a.toLowerCase().includes(query)),
  );
}

export function resolveSlashCommand(rawInput: string): SlashLocalAction | null {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith("/")) return null;
  const token = trimmed.split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  const matched = SLASH_COMMANDS.find(
    (cmd) =>
      cmd.command.toLowerCase() === token ||
      cmd.aliases.some((a) => `/${a.toLowerCase()}` === token),
  );
  return matched ? matched.action : null;
}

const CATEGORY_LABELS: Record<string, string> = {
  travel: "差旅报销",
  daily: "日常费用",
  entertainment: "业务招待",
  needs_review: "待核对",
};

const STATUS_LABELS: Record<string, string> = {
  pending: "待核验",
  confirmed: "已确认可报销",
  needs_input: "待补充信息",
  duplicate_suspected: "疑似重复",
  skipped_duplicate: "已跳过重复",
  submitted: "已提交审批",
};

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportBatchInvoicesCsv(invoices: InvoiceRow[], batchTitle?: string): number {
  if (invoices.length === 0) return 0;
  const header = [
    "消费日期",
    "开票方/商户",
    "费用类别",
    "归属项目",
    "金额(元)",
    "核验状态",
    "发票号码",
    "用途与摘要",
  ];
  const lines = invoices.map((row) =>
    [
      row.serviceDate,
      row.vendor,
      CATEGORY_LABELS[row.category] ?? row.category,
      row.projectName ?? "",
      row.amountYuan,
      STATUS_LABELS[row.status] ?? row.status,
      row.invoiceNumber ?? "",
      row.description,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  const csv = `\uFEFF${[header.join(","), ...lines].join("\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const safeTitle = (batchTitle ?? "当前批次").replace(/[\\/:*?"<>|]/g, "_").trim() || "当前批次";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeTitle}_票据明细_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return invoices.length;
}

export interface CompactSessionResult {
  compacted: boolean;
  tokensBefore: number;
  tokensAfter: number;
  error?: string;
}

export async function compactActiveSession(): Promise<CompactSessionResult> {
  try {
    const res = await fetch("/api/sessions/compact", { method: "POST" });
    const data = (await res.json()) as Partial<CompactSessionResult> & { error?: string };
    if (!res.ok) {
      return {
        compacted: false,
        tokensBefore: 0,
        tokensAfter: 0,
        error: data.error ?? "精简对话记录失败",
      };
    }
    return {
      compacted: Boolean(data.compacted),
      tokensBefore: data.tokensBefore ?? 0,
      tokensAfter: data.tokensAfter ?? 0,
    };
  } catch {
    return {
      compacted: false,
      tokensBefore: 0,
      tokensAfter: 0,
      error: "网络请求失败，无法精简对话记录",
    };
  }
}
