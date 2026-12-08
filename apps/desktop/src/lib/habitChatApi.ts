import type { AgUiEvent, TimelineItem, UploadedAttachment } from "../types/agui";
import { readAgUiSseResponse } from "./agentBridge";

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
  await readAgUiSseResponse(resp, onEvent);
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

export function resolveHabitCard(
  items: TimelineItem[],
  cardId: string,
  resolutionLabel: string,
): TimelineItem[] {
  return items.map((item) =>
    item.kind === "card" && item.id === cardId
      ? { ...item, state: "resolved", resolutionLabel }
      : item,
  );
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
