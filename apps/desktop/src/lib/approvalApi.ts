import type { InvoiceRow, ReimbursedRecord, SessionSummary } from "../types/agui";

export interface ApprovalPreviewField {
  id: string;
  name: string;
  widgetType: string;
  value: unknown;
  editable: boolean;
  options?: string[];
  childOptions?: Record<string, string[]>;
}

export interface ApprovalPreviewAttachment {
  invoiceId: string;
  vendor: string;
  amountYuan: string;
  fileName: string;
  exists: boolean;
}

export interface ApprovalPreviewPayload {
  ok: boolean;
  provider?: string | null;
  hasApprovalConnector?: boolean;
  hasFeishuApproval: boolean;
  approvalCode: string;
  approvalName: string;
  invoiceCount: number;
  totalYuan: string;
  invoiceIds: string[];
  fields: ApprovalPreviewField[];
  attachments: ApprovalPreviewAttachment[];
}

export interface ApprovalSubmitResponse {
  ok: boolean;
  instanceCode: string;
  invoices: InvoiceRow[];
  reimbursedLedger: ReimbursedRecord[];
  sessions: SessionSummary[];
}

export interface ApprovalReopenResponse {
  ok: boolean;
  reopenedCount: number;
  remoteCanceled: boolean;
  remoteNotice: string;
  invoices: InvoiceRow[];
  reimbursedLedger: ReimbursedRecord[];
  sessions: SessionSummary[];
}

export async function fetchApprovalPreview(invoiceIds?: string[]): Promise<ApprovalPreviewPayload> {
  const res = await fetch("/api/approvals/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoiceIds: invoiceIds ?? [] }),
  });
  const data = (await res.json()) as ApprovalPreviewPayload & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `生成审批预览失败（${res.status}）`);
  return data;
}

export interface FeishuFieldOptionsMap {
  options: Record<string, string[]>;
  childOptions: Record<string, Record<string, string[]>>;
}

export async function fetchFeishuFieldOptions(
  invoiceIds?: string[],
): Promise<FeishuFieldOptionsMap> {
  const payload = await fetchApprovalPreview(invoiceIds);
  const options: Record<string, string[]> = {};
  const childOptions: Record<string, Record<string, string[]>> = {};
  for (const f of payload.fields) {
    if (f.options && f.options.length > 0) options[f.id] = f.options;
    if (f.childOptions && Object.keys(f.childOptions).length > 0) {
      childOptions[f.id] = f.childOptions;
    }
  }
  return { options, childOptions };
}

export async function submitApproval(
  invoiceIds: string[],
  formJson?: string,
): Promise<ApprovalSubmitResponse> {
  const res = await fetch("/api/approvals/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoiceIds, formJson }),
  });
  const data = (await res.json()) as ApprovalSubmitResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `提交在线审批失败（${res.status}）`);
  return data;
}

export const submitFeishuApproval = submitApproval;

export async function reopenApproval(req: {
  instanceCode?: string;
  invoiceIds?: string[];
  cancelRemote?: boolean;
}): Promise<ApprovalReopenResponse> {
  const res = await fetch("/api/approvals/reopen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  const data = (await res.json()) as ApprovalReopenResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `撤回并重开审批失败（${res.status}）`);
  return data;
}

export const reopenFeishuApproval = reopenApproval;

export async function syncApprovalsNow(): Promise<{
  ok: boolean;
  syncedCount: number;
  reimbursedLedger: ReimbursedRecord[];
}> {
  const res = await fetch("/api/approvals/sync", { method: "POST" });
  const data = (await res.json()) as {
    ok: boolean;
    syncedCount: number;
    reimbursedLedger: ReimbursedRecord[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `同步历史审批失败（${res.status}）`);
  return data;
}

export const syncFeishuApprovalsNow = syncApprovalsNow;
