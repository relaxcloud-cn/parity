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
  projectName: string;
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
    projectName: str(raw, "projectName", "project_name"),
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

export interface SubstituteCandidateItem {
  id: string;
  vendor: string;
  date: string;
  invoiceNumber?: string;
  faceYuan: string;
  faceCents: number;
}

export function parseCentsField(raw: unknown, yuanFallback: string): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  const n = Number.parseFloat(yuanFallback);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function formatCentsYuan(cents: number): string {
  return (cents / 100).toFixed(2);
}

function parseOneSubstituteCandidate(item: unknown): SubstituteCandidateItem | null {
  if (!item || typeof item !== "object") return null;
  const r = item as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : "";
  if (!id) return null;
  const faceYuan = typeof r.faceYuan === "string" ? r.faceYuan : "0.00";
  const invoiceNumber = typeof r.invoiceNumber === "string" ? r.invoiceNumber : "";
  return {
    id,
    vendor: typeof r.vendor === "string" ? r.vendor : "未命名替票",
    date: typeof r.date === "string" ? r.date : "-",
    ...(invoiceNumber ? { invoiceNumber } : {}),
    faceYuan,
    faceCents: parseCentsField(r.faceCents, faceYuan),
  };
}

export function extractSubstituteCandidates(raw: unknown): SubstituteCandidateItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(parseOneSubstituteCandidate)
    .filter((item): item is SubstituteCandidateItem => item !== null);
}
