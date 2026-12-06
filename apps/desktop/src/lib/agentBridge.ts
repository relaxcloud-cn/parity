import type {
  ActiveSessionPayload,
  AgUiEvent,
  CardAction,
  InvoiceCategory,
  InvoiceRole,
  InvoiceRow,
  InvoiceStatus,
  UploadedAttachment,
  UsageOverviewPayload,
  WorkbenchInitPayload,
} from "../types/agui";
import { buildFollowupDemoEvents, buildInitialDemoEvents } from "./demoStream";

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
}

let httpBackendConnected = false;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as TauriWindow);
}

export function isLiveBackend(): boolean {
  return isTauriRuntime() || httpBackendConnected;
}

export async function fetchWorkbenchState(): Promise<WorkbenchInitPayload | null> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<WorkbenchInitPayload>("get_workbench_state");
  }
  try {
    const res = await fetch("/api/workbench");
    if (!res.ok) return null;
    const data = (await res.json()) as WorkbenchInitPayload;
    httpBackendConnected = true;
    return data;
  } catch {
    httpBackendConnected = false;
    return null;
  }
}

export async function createBackendSession(title?: string): Promise<ActiveSessionPayload | null> {
  if (!httpBackendConnected) return null;
  const res = await fetch("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) return null;
  return (await res.json()) as ActiveSessionPayload;
}

export async function selectBackendSession(threadId: string): Promise<ActiveSessionPayload | null> {
  if (!httpBackendConnected) return null;
  const res = await fetch("/api/sessions/select", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threadId }),
  });
  if (!res.ok) return null;
  return (await res.json()) as ActiveSessionPayload;
}

export async function renameBackendSession(threadId: string, title: string): Promise<boolean> {
  if (!httpBackendConnected) return false;
  const res = await fetch("/api/sessions/rename", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threadId, title }),
  });
  return res.ok;
}

export async function settleBackendSession(
  threadId: string,
  settled: boolean,
): Promise<import("../types/agui").SessionSummary[] | null> {
  if (!httpBackendConnected) return null;
  try {
    const res = await fetch("/api/sessions/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, settled }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { sessions?: import("../types/agui").SessionSummary[] };
    return Array.isArray(data.sessions) ? data.sessions : null;
  } catch {
    return null;
  }
}

export interface DeleteSessionResponse {
  ok: boolean;
  sessions: import("../types/agui").SessionSummary[];
  reimbursedLedger: import("../types/agui").ReimbursedRecord[];
  invoices: import("../types/agui").InvoiceRow[];
  activeSession: ActiveSessionPayload;
}

export async function deleteBackendSession(
  threadId: string,
): Promise<DeleteSessionResponse | null> {
  if (!httpBackendConnected) return null;
  const res = await fetch("/api/sessions/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threadId }),
  });
  if (!res.ok) return null;
  return (await res.json()) as DeleteSessionResponse;
}

export async function fetchUsageOverview(): Promise<UsageOverviewPayload | null> {
  try {
    const res = await fetch("/api/usage");
    if (!res.ok) return null;
    return (await res.json()) as UsageOverviewPayload;
  } catch {
    return null;
  }
}

export async function steerActiveTurn(
  message: string,
  mode: "steer" | "follow_up" = "steer",
): Promise<boolean> {
  if (!httpBackendConnected) return false;
  try {
    const res = await fetch("/api/turn/steer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, mode }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return data.ok === true;
  } catch {
    return false;
  }
}

export async function abortActiveTurn(reason?: string): Promise<boolean> {
  if (!httpBackendConnected) return false;
  try {
    const res = await fetch("/api/turn/abort", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return data.ok === true;
  } catch {
    return false;
  }
}

function dispatchSseFrame(frame: string, onEvent: (event: AgUiEvent) => void): AgUiEvent | null {
  const dataLines: string[] = [];
  for (const rawLine of frame.split(/\r?\n/)) {
    if (rawLine.startsWith("data:")) {
      dataLines.push(rawLine.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return null;
  const payload = dataLines.join("\n").trim();
  if (!payload || payload === "[DONE]") return null;
  const ev = JSON.parse(payload) as AgUiEvent;
  onEvent(ev);
  return ev;
}

function isTerminalSseEvent(ev: AgUiEvent | null): boolean {
  return (
    ev !== null &&
    (ev.type === "RUN_FINISHED" || ev.type === "RUN_ERROR" || ev.type === "INTERACTIVE_CARD")
  );
}

async function consumeSseResponse(
  res: Response,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminated = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      if (isTerminalSseEvent(dispatchSseFrame(frame, onEvent))) {
        terminated = true;
      }
    }
  }
  if (buffer.trim().length > 0 && isTerminalSseEvent(dispatchSseFrame(buffer, onEvent))) {
    terminated = true;
  }
  if (!terminated) {
    onEvent({
      type: "RUN_ERROR",
      run_id: "sse_eof",
      message: "实时连接已断开（服务可能刚刚重启），已停止等待，请直接重试或继续发送指令。",
    });
  }
}

async function consumeSseStream(
  url: string,
  body: unknown,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
  });
  await consumeSseResponse(res, onEvent);
}

export async function subscribeSessionStream(
  threadId: string,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (!httpBackendConnected || !threadId) return;
  const res = await fetch(`/api/sessions/${encodeURIComponent(threadId)}/stream`, {
    method: "GET",
    headers: { Accept: "text/event-stream" },
  });
  await consumeSseResponse(res, onEvent);
}

export async function runAgentTurn(
  prompt: string,
  onEvent: (event: AgUiEvent) => void,
  attachments: UploadedAttachment[] = [],
): Promise<void> {
  if (isTauriRuntime()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const channel = new Channel<AgUiEvent>();
    channel.onmessage = onEvent;
    await invoke("start_turn", { prompt, onEvent: channel });
    return;
  }
  if (httpBackendConnected) {
    await consumeSseStream("/api/turn", { prompt, attachments }, onEvent);
    return;
  }

  for (const ev of buildInitialDemoEvents(prompt)) {
    onEvent(ev);
  }
}

export async function sendCardAction(
  action: CardAction,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (isTauriRuntime()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const channel = new Channel<AgUiEvent>();
    channel.onmessage = onEvent;
    await invoke("submit_card_action", { action, onEvent: channel });
    return;
  }
  if (httpBackendConnected) {
    await consumeSseStream("/api/card-action", action, onEvent);
    return;
  }

  for (const ev of buildFollowupDemoEvents(action)) {
    onEvent(ev);
  }
}

export interface InvoiceUpdatePatch {
  id: string;
  category?: InvoiceCategory;
  status?: InvoiceStatus;
  projectName?: string;
  description?: string;
  vendor?: string;
  role?: InvoiceRole;
}

export interface PrintAttachmentPage {
  id: string;
  invoiceId: string;
  vendor: string;
  serviceDate: string;
  amountYuan: string;
  docRole: "invoice" | "itinerary" | string;
  docLabel: string;
  pageNumber: number;
  totalPages: number;
  kind: "image" | "ofd_fallback" | string;
  imageUrl?: string;
  originalUrl: string;
  filename: string;
}

export async function fetchInvoicePrintPages(ids: string[]): Promise<PrintAttachmentPage[]> {
  if (!httpBackendConnected || ids.length === 0) return [];
  try {
    const res = await fetch("/api/invoices/print-pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { pages?: PrintAttachmentPage[] };
    return Array.isArray(data.pages) ? data.pages : [];
  } catch {
    return [];
  }
}

export async function updateInvoiceDetails(
  patch: InvoiceUpdatePatch,
): Promise<InvoiceRow[] | null> {
  if (!httpBackendConnected) return null;
  try {
    const res = await fetch("/api/invoices/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { invoices?: InvoiceRow[] };
    return Array.isArray(data.invoices) ? data.invoices : null;
  } catch {
    return null;
  }
}
