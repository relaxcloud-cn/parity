import type {
  ActiveSessionPayload,
  AgUiEvent,
  CardAction,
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
    return res.ok;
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
    return res.ok;
  } catch {
    return false;
  }
}

function dispatchSseFrame(frame: string, onEvent: (event: AgUiEvent) => void): void {
  const dataLines: string[] = [];
  for (const rawLine of frame.split(/\r?\n/)) {
    if (rawLine.startsWith("data:")) {
      dataLines.push(rawLine.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return;
  const payload = dataLines.join("\n").trim();
  if (!payload || payload === "[DONE]") return;
  onEvent(JSON.parse(payload) as AgUiEvent);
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
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      dispatchSseFrame(frame, onEvent);
    }
  }
  if (buffer.trim().length > 0) {
    dispatchSseFrame(buffer, onEvent);
  }
}

export async function runAgentTurn(
  prompt: string,
  onEvent: (event: AgUiEvent) => void,
): Promise<void> {
  if (isTauriRuntime()) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const channel = new Channel<AgUiEvent>();
    channel.onmessage = onEvent;
    await invoke("start_turn", { prompt, onEvent: channel });
    return;
  }
  if (httpBackendConnected) {
    await consumeSseStream("/api/turn", { prompt }, onEvent);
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
