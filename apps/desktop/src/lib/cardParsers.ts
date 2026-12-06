import type { AgUiCard, InvoiceCategory } from "../types/agui";

export interface DuplicateCardItem {
  key: string;
  invoiceId: string;
  title: string;
  candidateLine: string;
  matchedBadge: string;
  matchedTitle: string;
  matchedReason: string;
  inspectIds: string[];
}

export interface ClassifyCardItem {
  key: string;
  invoiceId: string;
  date: string;
  vendor: string;
  amountYuan: string;
  description: string;
  suggested: InvoiceCategory;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(raw: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = raw[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function formatMatched(rawId: string, rawTitle: string): { badge: string; title: string } {
  const cleaned = rawTitle.replace(/^手动标记已报销\s*[·•]\s*/, "").trim();
  if (rawId.startsWith("manual:")) return { badge: "本地已报销台账", title: cleaned || "历史已报" };
  if (!rawId || UUID_RE.test(rawId)) return { badge: "历史审批台账", title: cleaned || "历史已报" };
  return { badge: `审批单 ${rawId.slice(0, 12)}`, title: cleaned || rawId };
}

function collectInspectIds(invoiceId: string, matchedId: string): string[] {
  const out: string[] = [];
  if (UUID_RE.test(invoiceId)) out.push(invoiceId);
  if (matchedId.startsWith("manual:")) {
    const id = matchedId.slice("manual:".length).trim();
    if (UUID_RE.test(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

function parseDuplicateItem(
  raw: Record<string, unknown>,
  idx: number,
  fallbackTitle: string,
): DuplicateCardItem {
  const invoiceId = str(raw, "invoiceId", "invoice_id");
  const date = str(raw, "candidateDate", "candidate_date");
  const summary = str(raw, "candidateSummary", "candidate_summary");
  const matchedId = str(raw, "matchedApprovalId", "matched_approval_id");
  const matched = formatMatched(matchedId, str(raw, "matchedTitle", "matched_title"));
  const candidateLine =
    date && !summary.startsWith(date) ? `${date} · ${summary}` : summary || date || "—";
  return {
    key: invoiceId || `dup_${idx}`,
    invoiceId,
    title: str(raw, "title") || fallbackTitle,
    candidateLine,
    matchedBadge: matched.badge,
    matchedTitle: matched.title,
    matchedReason: str(raw, "matchedReason", "matched_reason"),
    inspectIds: collectInspectIds(invoiceId, matchedId),
  };
}

export function extractDuplicateItems(card: AgUiCard): DuplicateCardItem[] {
  const list = card.payload.items;
  if (Array.isArray(list) && list.length > 0) {
    return list.map((it, idx) =>
      parseDuplicateItem(
        (it && typeof it === "object" ? it : {}) as Record<string, unknown>,
        idx,
        card.title,
      ),
    );
  }
  return [parseDuplicateItem(card.payload, 0, card.title)];
}

function parseClassifyItem(raw: Record<string, unknown>, idx: number): ClassifyCardItem {
  const invoiceId = str(raw, "invoiceId", "invoice_id");
  const cat = str(raw, "suggestedCategory", "suggested_category");
  const suggested: InvoiceCategory = cat === "travel" || cat === "entertainment" ? cat : "daily";
  return {
    key: invoiceId || `cls_${idx}`,
    invoiceId,
    date: str(raw, "date", "serviceDate"),
    vendor: str(raw, "vendor", "sellerName"),
    amountYuan: str(raw, "amountYuan") || "0",
    description: str(raw, "description"),
    suggested,
  };
}

export function extractClassifyItems(card: AgUiCard): ClassifyCardItem[] {
  const list = card.payload.items;
  if (Array.isArray(list) && list.length > 0) {
    return list.map((it, idx) =>
      parseClassifyItem((it && typeof it === "object" ? it : {}) as Record<string, unknown>, idx),
    );
  }
  return [parseClassifyItem(card.payload, 0)];
}
