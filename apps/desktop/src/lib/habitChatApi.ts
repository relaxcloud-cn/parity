import type { AgUiEvent, TimelineItem } from "../types/agui";
import { summarizeToolArgs } from "./toolDisplay";

export function applyHabitEvent(prev: TimelineItem[], ev: AgUiEvent): TimelineItem[] {
  if (ev.type === "TEXT_MESSAGE_START") {
    return [...prev, { kind: "assistant", id: ev.message_id, text: "", streaming: true }];
  }
  if (ev.type === "TEXT_MESSAGE_CONTENT") {
    const idx = prev.findIndex((i) => i.kind === "assistant" && i.id === ev.message_id);
    if (idx === -1) {
      return [...prev, { kind: "assistant", id: ev.message_id, text: ev.delta, streaming: true }];
    }
    return prev.map((item, i) =>
      i === idx && item.kind === "assistant" ? { ...item, text: item.text + ev.delta } : item,
    );
  }
  if (ev.type === "TEXT_MESSAGE_END") {
    return prev.map((item) =>
      item.kind === "assistant" && item.id === ev.message_id ? { ...item, streaming: false } : item,
    );
  }
  if (ev.type === "TOOL_CALL_START") {
    return [
      ...prev,
      {
        kind: "tool",
        id: ev.tool_call_id,
        toolName: ev.tool_name,
        done: false,
        startedAt: Date.now(),
      },
    ];
  }
  if (ev.type === "TOOL_CALL_ARGS") {
    return prev.map((item) => {
      if (item.kind !== "tool" || item.id !== ev.tool_call_id) return item;
      const detail = summarizeToolArgs(item.toolName, ev.args);
      return detail ? { ...item, detail } : item;
    });
  }
  if (ev.type === "TOOL_CALL_END") {
    return prev.map((item) =>
      item.kind === "tool" && item.id === ev.tool_call_id
        ? { ...item, done: true, finishedAt: Date.now() }
        : item,
    );
  }
  if (ev.type === "INTERACTIVE_CARD") {
    return [...prev, { kind: "card", id: ev.card.card_id, card: ev.card, state: "pending" }];
  }
  if (ev.type === "RUN_ERROR") {
    return [
      ...prev,
      {
        kind: "assistant",
        id: `err_${Date.now()}`,
        text: `处理出错：${ev.message}`,
        streaming: false,
      },
    ];
  }
  return prev;
}

function parseSseFrame(frame: string): AgUiEvent | null {
  const dataLines = frame
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim());
  if (dataLines.length === 0) return null;
  try {
    return JSON.parse(dataLines.join("\n")) as AgUiEvent;
  } catch {
    return null;
  }
}

export interface FocusHabitContext {
  key: string;
  label: string;
  content: string;
}

export async function streamHabitChat(
  messages: Array<{ role: string; content: string }>,
  onEvent: (ev: AgUiEvent) => void,
  focusHabit?: FocusHabitContext | null,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/memories/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(focusHabit ? { messages, focusHabit } : { messages }),
    ...(signal ? { signal } : {}),
  });
  if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop() ?? "";
    for (const frame of frames) {
      const ev = parseSseFrame(frame);
      if (ev) onEvent(ev);
    }
  }
}

export async function applyHabitChanges(
  changes: Array<{ op: string; key: string; content?: string }>,
): Promise<{ memories?: unknown[]; suggestions?: unknown[] }> {
  const resp = await fetch("/api/memories/apply-changes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ changes }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as { memories?: unknown[]; suggestions?: unknown[] };
}
