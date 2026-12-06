import type { InvoiceCategory, InvoiceRow } from "../types/agui";

export interface MentionMatch {
  start: number;
  end: number;
  query: string;
}

const CATEGORY_ZH: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待费",
  needs_review: "待归类",
};

/** 从光标位置识别 `@关键词` 提及（自动忽略邮箱中间的 @） */
export function detectMentionQuery(text: string, cursor: number): MentionMatch | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  const atIdx = before.lastIndexOf("@");
  if (atIdx < 0) return null;
  if (atIdx > 0) {
    const prevChar = before[atIdx - 1] ?? "";
    if (!/\s/.test(prevChar)) return null;
  }
  const query = before.slice(atIdx + 1);
  if (/[\s\n]/.test(query)) return null;
  return { start: atIdx, end: safeCursor, query };
}

function mentionPriority(row: InvoiceRow): number {
  if (row.status === "skipped_duplicate") return 2;
  if (row.status === "submitted") return 1;
  return 0;
}

/** 按商户、金额、日期、描述、项目或票号实时过滤候选票据（已排除的排在最后） */
export function filterMentionInvoices(invoices: InvoiceRow[], query: string): InvoiceRow[] {
  const q = query.trim().toLowerCase();
  const matched = q
    ? invoices.filter((row) => {
        const hay = [
          row.vendor,
          row.description,
          row.amountYuan,
          row.serviceDate,
          row.invoiceNumber ?? "",
          row.projectName ?? "",
          CATEGORY_ZH[row.category],
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
    : [...invoices];
  matched.sort((a, b) => mentionPriority(a) - mentionPriority(b));
  return matched.slice(0, 20);
}

export interface ParsedUserMention {
  id?: string;
  vendor: string;
  amountYuan: string;
  date?: string;
}

export interface ParsedUserMessage {
  text: string;
  mentions: ParsedUserMention[];
  isSubstituteImport: boolean;
}

const MENTION_BLOCK_RE = /\n*\s*\[用户通过 @ 指定的票据[^\]]*\]\s*([\s\S]*)$/;
const SUB_TAG_RE = /^【用户指定以下附件为替票[^】]*】\s*\n?/;

function parseMentionLine(line: string): ParsedUserMention | null {
  const cleaned = line.replace(/^-\s*/, "").trim();
  if (!cleaned) return null;
  const fields: Record<string, string> = {};
  for (const part of cleaned.split("|")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k && v) fields[k] = v;
  }
  if (!fields.商户) return null;
  return {
    ...(fields.id ? { id: fields.id } : {}),
    vendor: fields.商户,
    amountYuan: (fields.金额 ?? "").replace(/^¥/, ""),
    ...(fields.日期 ? { date: fields.日期 } : {}),
  };
}

/** 剥离发给模型的隐藏技术上下文，还原干净的用户消息与结构化 @ 票据胶囊 */
export function parseUserMessageDisplay(rawText: string): ParsedUserMessage {
  let working = rawText;
  let isSubstituteImport = false;
  if (SUB_TAG_RE.test(working)) {
    isSubstituteImport = true;
    working = working.replace(SUB_TAG_RE, "");
  }
  const mentions: ParsedUserMention[] = [];
  const blockMatch = working.match(MENTION_BLOCK_RE);
  if (blockMatch) {
    working = working.slice(0, blockMatch.index ?? working.length).trim();
    const body = blockMatch[1] ?? "";
    for (const line of body.split("\n")) {
      const parsed = parseMentionLine(line);
      if (parsed) mentions.push(parsed);
    }
  }
  return { text: working.trim(), mentions, isSubstituteImport };
}

export function formatMentionToken(row: InvoiceRow): string {
  const shortVendor = row.vendor.length > 14 ? `${row.vendor.slice(0, 14)}…` : row.vendor;
  return `@${shortVendor}(¥${row.amountYuan})`;
}

/** 将用户 @ 提及的票据组装成精准 UUID 上下文，方便模型单步准确修改 */
export function attachMentionContext(text: string, mentioned: InvoiceRow[]): string {
  if (mentioned.length === 0) return text;
  const lines = mentioned.map((row) => {
    const parts = [
      `id=${row.id}`,
      `日期=${row.serviceDate}`,
      `商户=${row.vendor}`,
      `金额=¥${row.amountYuan}`,
      `分类=${CATEGORY_ZH[row.category]}`,
      row.projectName ? `项目=${row.projectName}` : null,
      `当前描述=${row.description || "无"}`,
    ].filter(Boolean);
    return `- ${parts.join(" | ")}`;
  });
  return `${text}\n\n[用户通过 @ 指定的票据（请直接按对应 id 调用 ledger_upsert 更新，勿改动其他票据）]\n${lines.join("\n")}`;
}
