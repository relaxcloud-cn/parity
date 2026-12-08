import type { AgUiEvent, InvoiceRow, SessionSummary, UploadedAttachment } from "../types/agui";
import { readAgUiSseResponse } from "./agentBridge";

export interface InboxPayload {
  ok: boolean;
  count: number;
  totalYuan: string;
  invoices: InvoiceRow[];
}

export interface InboxMoveResponse {
  ok: boolean;
  threadId?: string;
  createdNew?: boolean;
  movedCount: number;
  inboxInvoices: InvoiceRow[];
  invoices: InvoiceRow[];
  sessions: SessionSummary[];
}

export async function fetchInbox(): Promise<InboxPayload> {
  const res = await fetch("/api/inbox");
  const data = (await res.json()) as InboxPayload & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `加载票夹失败（${res.status}）`);
  return data;
}

export async function promoteInboxInvoices(req: {
  invoiceIds: string[];
  targetThreadId?: string;
  newBatchTitle?: string;
}): Promise<InboxMoveResponse> {
  const res = await fetch("/api/inbox/promote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  const data = (await res.json()) as InboxMoveResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `移入报销批次失败（${res.status}）`);
  return data;
}

export async function returnInvoicesToInbox(invoiceIds: string[]): Promise<InboxMoveResponse> {
  const res = await fetch("/api/inbox/return", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoiceIds }),
  });
  const data = (await res.json()) as InboxMoveResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `放回待报销票夹失败（${res.status}）`);
  return data;
}

export async function deleteInboxInvoices(
  invoiceIds: string[],
): Promise<{ ok: boolean; deletedCount: number; inboxInvoices: InvoiceRow[] }> {
  const res = await fetch("/api/inbox/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoiceIds }),
  });
  const data = (await res.json()) as {
    ok: boolean;
    deletedCount: number;
    inboxInvoices: InvoiceRow[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `删除票夹票据失败（${res.status}）`);
  return data;
}

export async function streamInboxChat(
  messages: { role: "user" | "assistant"; content: string }[],
  attachments: UploadedAttachment[],
  onEvent: (ev: AgUiEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/inbox/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ messages, attachments }),
    ...(signal ? { signal } : {}),
  });
  await readAgUiSseResponse(res, onEvent);
}
