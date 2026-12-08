import type { AgUiEvent, TimelineItem, UploadedAttachment } from "../types/agui";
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
  attachments?: UploadedAttachment[],
): Promise<void> {
  const payload: Record<string, unknown> = { messages };
  if (focusHabit) payload.focusHabit = focusHabit;
  if (attachments && attachments.length > 0) payload.attachments = attachments;
  const resp = await fetch("/api/memories/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(payload),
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

export function buildHabitInitialGreeting(
  hasLlm: boolean,
  memoriesCount: number,
  justOnboarded: boolean,
): string {
  if (!hasLlm) {
    return "请先前往左侧「偏好设置」完成智能引擎配置，即可在此通过对话建立与维护报销记忆。";
  }
  if (memoriesCount === 0) {
    const prefix = justOnboarded ? "智能引擎已就绪。" : "欢迎使用报销记忆配置。";
    return `${prefix}您可填写下方快速配置表单（均为选填，可随时跳过），或直接在此输入您的报销偏好与习惯。`;
  }
  return "当前为独立报销记忆会话（与工作台核验隔离）。您可直接指令新增、拆分、修改或删除左侧记忆，确认后即时生效。";
}

export function makeHabitWelcomeItem(text: string): TimelineItem {
  return { kind: "assistant", id: "welcome", text, streaming: false };
}

export function makeHabitUserItem(text: string, attachments: UploadedAttachment[]): TimelineItem {
  const effectiveText = text || "请阅读以上上传的图片/文件，帮我提炼或调整报销记忆规则";
  return attachments.length > 0
    ? { kind: "user", id: `u_${Date.now()}`, text: effectiveText, attachments }
    : { kind: "user", id: `u_${Date.now()}`, text: effectiveText };
}

export function finishHabitStreaming(items: TimelineItem[]): TimelineItem[] {
  return items.map((i) => (i.kind === "assistant" && i.streaming ? { ...i, streaming: false } : i));
}

const SURVEY_SKIP_KEY = "invoice_agent_habit_survey_skipped";

export function isHabitSurveySkipped(): boolean {
  try {
    return window.localStorage.getItem(SURVEY_SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

export function markHabitSurveySkipped(): void {
  try {
    window.localStorage.setItem(SURVEY_SKIP_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

export function buildHabitPlaceholder(
  hasLlm: boolean,
  focusedHabit?: FocusHabitContext | null,
): string {
  if (!hasLlm) return "请先前往「偏好设置」完成智能引擎配置…";
  if (focusedHabit) return `直接说想怎么改「${focusedHabit.label}」，或粘贴/拖入截图…`;
  return "输入报销记忆指令，粘贴截图，或拖入制度文档 / 票据…";
}

export function getHabitQuickPrompts(memoriesCount: number): string[] {
  return memoriesCount === 0
    ? ["引导我逐项配置报销记忆", "基于历史票据自动提炼记忆"]
    : ["梳理并规范现有报销记忆", "调整加班打车时间段口径"];
}

export function buildHabitPayloadMessages(
  timeline: TimelineItem[],
): Array<{ role: "user" | "assistant"; content: string }> {
  return timeline
    .filter(
      (m): m is Extract<TimelineItem, { kind: "user" | "assistant" }> =>
        (m.kind === "user" || m.kind === "assistant") && m.text.trim().length > 0,
    )
    .map((m) => ({ role: m.kind, content: m.text }));
}
