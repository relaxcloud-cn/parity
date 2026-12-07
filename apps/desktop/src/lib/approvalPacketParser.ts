import type { InvoiceRow } from "../types/agui";
import type { ApprovalPreviewField, FeishuFieldOptionsMap } from "./approvalApi";

export function deriveSubmittedMap(
  packets: AgUiApprovalPacket[],
  invoices: InvoiceRow[],
  localMap: Record<string, string>,
): Record<string, string> {
  const byId = new Map(invoices.map((inv) => [inv.id, inv]));
  const merged: Record<string, string> = { ...localMap };
  for (const pkt of packets) {
    if (merged[pkt.key] || pkt.invoiceIds.length === 0) continue;
    const matched = pkt.invoiceIds
      .map((id) => byId.get(id))
      .filter((inv): inv is InvoiceRow => inv !== undefined);
    if (
      matched.length === pkt.invoiceIds.length &&
      matched.every((i) => i.status === "submitted")
    ) {
      merged[pkt.key] = matched.find((i) => i.approvalInstanceId)?.approvalInstanceId ?? "已提交";
    }
  }
  return merged;
}

export function mergeFieldOptions(
  fields: ApprovalPreviewField[],
  schemaOpts: FeishuFieldOptionsMap | null,
): ApprovalPreviewField[] {
  if (!schemaOpts) return fields;
  return fields.map((f) => {
    const opts = schemaOpts.options[f.id];
    const cOpts = schemaOpts.childOptions[f.id];
    if (!opts && !cOpts) return f;
    return {
      ...f,
      ...(opts ? { options: opts } : {}),
      ...(cOpts ? { childOptions: cOpts } : {}),
    };
  });
}

export interface AgUiApprovalPacket {
  key: string;
  label: string;
  dateRange: string;
  totalYuan: string;
  invoiceIds: string[];
  itemCount: number;
  fields: ApprovalPreviewField[];
}

function readString(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function normalizeField(raw: unknown, idx: number): ApprovalPreviewField | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = readString(o, ["id", "widget_id"]) || `field_${idx}`;
  const name = readString(o, ["name", "label"]) || id;
  const widgetType = readString(o, ["widgetType", "widget_type", "type"]) || "input";
  const options = Array.isArray(o.options)
    ? o.options.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : undefined;
  const rawChild = o.childOptions ?? o.child_options;
  const childOptions =
    rawChild && typeof rawChild === "object" && !Array.isArray(rawChild)
      ? (rawChild as Record<string, string[]>)
      : undefined;
  return {
    id,
    name,
    widgetType,
    value: o.value ?? "",
    editable: o.editable !== false && widgetType !== "formula",
    ...(options && options.length > 0 ? { options } : {}),
    ...(childOptions ? { childOptions } : {}),
  };
}

export function parseApprovalPackets(payload: Record<string, unknown>): AgUiApprovalPacket[] {
  const raw = payload.packets;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .map((entry, idx): AgUiApprovalPacket | null => {
      if (!entry || typeof entry !== "object") return null;
      const o = entry as Record<string, unknown>;
      const rawIds = o.invoiceIds ?? o.invoice_ids;
      const items = Array.isArray(o.items) ? o.items : [];
      const invoiceIds = Array.isArray(rawIds)
        ? rawIds.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : items
            .map((it) =>
              it && typeof it === "object"
                ? readString(it as Record<string, unknown>, ["id", "invoiceId", "invoice_id"])
                : "",
            )
            .filter(Boolean);
      const rawFields = Array.isArray(o.fields) ? o.fields : [];
      const fields = rawFields
        .map((f, fi) => normalizeField(f, fi))
        .filter((f): f is ApprovalPreviewField => f !== null);
      return {
        key: readString(o, ["key", "id"]) || `pkt_${idx}`,
        label: readString(o, ["label", "title"]) || `审批单 #${idx + 1}`,
        dateRange: readString(o, ["dateRange", "date_range"]),
        totalYuan: (readString(o, ["totalYuan", "total_yuan"]) || "0.00").replace(/^[¥￥]/, ""),
        invoiceIds,
        itemCount: Math.max(items.length, invoiceIds.length),
        fields,
      };
    })
    .filter((p): p is AgUiApprovalPacket => p !== null);
}
