import { create } from "zustand";
import type {
  AgUiEvent,
  AppConfigSummary,
  ArtifactFile,
  CardAction,
  DesktopStatus,
  InvoiceCategory,
  InvoiceRow,
  MemoryEntry,
  NavSection,
  SessionSummary,
  TimelineItem,
  TokenUsage,
} from "../types/agui";
import {
  abortActiveTurn,
  createBackendSession,
  fetchWorkbenchState,
  isLiveBackend,
  isTauriRuntime,
  runAgentTurn,
  selectBackendSession,
  sendCardAction,
  steerActiveTurn,
} from "./agentBridge";
import { INITIAL_DEMO_INVOICES } from "./demoStream";

export type LedgerFilter = "all" | "pending" | "duplicate" | "confirmed";
export type PreviewMode = "invoice" | "sheet";

interface WorkbenchStore {
  activeNav: NavSection;
  timeline: TimelineItem[];
  activeThreadId: string | null;
  activeSessionTitle: string;
  sessions: SessionSummary[];
  sessionUsage: TokenUsage;
  liveTurnTokens: number;
  invoices: InvoiceRow[];
  config: AppConfigSummary | null;
  memories: MemoryEntry[];
  artifacts: ArtifactFile[];
  desktopStatus: DesktopStatus | null;
  filter: LedgerFilter;
  selectedInvoiceId: string | null;
  previewMode: PreviewMode;
  running: boolean;
  setActiveNav: (nav: NavSection) => void;
  setDesktopStatus: (status: DesktopStatus) => void;
  setFilter: (filter: LedgerFilter) => void;
  selectInvoice: (id: string) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  hydrateFromBackend: () => Promise<void>;
  createNewSession: () => Promise<void>;
  switchSession: (threadId: string) => Promise<void>;
  openProfileCard: () => void;
  updateInvoiceStatus: (ids: string[], status: "submitted" | "confirmed") => Promise<void>;
  startPrompt: (prompt: string) => Promise<void>;
  steerTurn: (message: string) => Promise<void>;
  abortTurn: () => Promise<void>;
  handleCardAction: (action: CardAction, label: string) => Promise<void>;
  applyEvent: (event: AgUiEvent) => void;
}

function applyCardMutation(invoices: InvoiceRow[], action: CardAction): InvoiceRow[] {
  const targetId = typeof action.payload.invoiceId === "string" ? action.payload.invoiceId : null;
  if (action.action === "skip_duplicate" && targetId) {
    return invoices.map((r) => (r.id === targetId ? { ...r, status: "skipped_duplicate" } : r));
  }
  if (action.action === "keep_reimburse" && targetId) {
    return invoices.map((r) => (r.id === targetId ? { ...r, status: "confirmed" } : r));
  }
  if (action.action === "confirm_classify" && targetId) {
    const cat = (action.payload.category as InvoiceCategory | undefined) ?? "entertainment";
    return invoices.map((r) =>
      r.id === targetId ? { ...r, category: cat, status: "confirmed" } : r,
    );
  }
  if (action.action === "approve_submit") {
    return invoices.map((r) => (r.status === "confirmed" ? { ...r, status: "submitted" } : r));
  }
  return invoices;
}

function upsertAssistantDelta(
  timeline: TimelineItem[],
  messageId: string,
  delta: string,
): TimelineItem[] {
  const idx = timeline.findIndex((item) => item.kind === "assistant" && item.id === messageId);
  if (idx === -1) {
    return [...timeline, { kind: "assistant", id: messageId, text: delta, streaming: true }];
  }
  return timeline.map((item, i) =>
    i === idx && item.kind === "assistant"
      ? { ...item, text: item.text + delta, streaming: true }
      : item,
  );
}

function startAssistantMessage(timeline: TimelineItem[], messageId: string): TimelineItem[] {
  if (timeline.some((item) => item.kind === "assistant" && item.id === messageId)) return timeline;
  return [...timeline, { kind: "assistant", id: messageId, text: "", streaming: true }];
}

function finishAssistantMessage(timeline: TimelineItem[], messageId?: string): TimelineItem[] {
  return timeline.map((item) =>
    item.kind === "assistant" && (!messageId || item.id === messageId)
      ? { ...item, streaming: false }
      : item,
  );
}

function applySnapshotPatch(
  state: WorkbenchStore,
  snapshot: Record<string, unknown>,
): Partial<WorkbenchStore> {
  const patch: Partial<WorkbenchStore> = {};
  if (Array.isArray(snapshot.invoices)) {
    const nextInvoices = snapshot.invoices as InvoiceRow[];
    const keepSelected =
      state.selectedInvoiceId && nextInvoices.some((i) => i.id === state.selectedInvoiceId);
    patch.invoices = nextInvoices;
    patch.selectedInvoiceId = keepSelected
      ? state.selectedInvoiceId
      : (nextInvoices[0]?.id ?? null);
  }
  if (Array.isArray(snapshot.memories)) {
    patch.memories = snapshot.memories as MemoryEntry[];
  }
  if (Array.isArray(snapshot.artifacts)) {
    patch.artifacts = snapshot.artifacts as ArtifactFile[];
  }
  if (snapshot.config && typeof snapshot.config === "object") {
    patch.config = snapshot.config as AppConfigSummary;
  }
  return patch;
}

const initialInvoices = isTauriRuntime() ? [] : INITIAL_DEMO_INVOICES;

const EMPTY_USAGE: TokenUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  activeNav: "workbench",
  timeline: [],
  activeThreadId: null,
  activeSessionTitle: "当前报销核验",
  sessions: [],
  sessionUsage: EMPTY_USAGE,
  liveTurnTokens: 0,
  invoices: initialInvoices,
  config: null,
  memories: [],
  artifacts: [],
  desktopStatus: null,
  filter: "all",
  selectedInvoiceId: initialInvoices[0]?.id ?? null,
  previewMode: "invoice",
  running: false,

  setActiveNav: (activeNav) => set({ activeNav }),
  setDesktopStatus: (desktopStatus) => set({ desktopStatus }),
  setFilter: (filter) => set({ filter }),
  selectInvoice: (id) => set({ selectedInvoiceId: id, previewMode: "invoice" }),
  setPreviewMode: (previewMode) => set({ previewMode }),

  hydrateFromBackend: async () => {
    try {
      const data = await fetchWorkbenchState();
      if (!data) return;
      set((state) => ({
        invoices: data.invoices,
        desktopStatus: data.status,
        config: data.config ?? state.config,
        memories: data.memories ?? state.memories,
        artifacts: data.artifacts ?? state.artifacts,
        activeThreadId: data.activeSession?.threadId ?? state.activeThreadId,
        activeSessionTitle: data.activeSession?.title ?? state.activeSessionTitle,
        timeline: data.activeSession ? data.activeSession.timeline : state.timeline,
        sessionUsage: data.activeSession?.usage ?? state.sessionUsage,
        sessions: data.sessions ?? state.sessions,
        selectedInvoiceId:
          state.selectedInvoiceId && data.invoices.some((i) => i.id === state.selectedInvoiceId)
            ? state.selectedInvoiceId
            : (data.invoices[0]?.id ?? null),
      }));
    } catch {
      // 非本地服务环境时静默保持演示模式
    }
  },

  createNewSession: async () => {
    const next = await createBackendSession();
    if (!next) {
      set({ timeline: [] });
      return;
    }
    set({
      activeThreadId: next.threadId,
      activeSessionTitle: next.title,
      timeline: next.timeline,
      sessionUsage: next.usage ?? EMPTY_USAGE,
      liveTurnTokens: 0,
    });
    await get().hydrateFromBackend();
  },

  switchSession: async (threadId) => {
    const next = await selectBackendSession(threadId);
    if (!next) return;
    set({
      activeThreadId: next.threadId,
      activeSessionTitle: next.title,
      timeline: next.timeline,
      sessionUsage: next.usage ?? EMPTY_USAGE,
      liveTurnTokens: 0,
    });
  },

  openProfileCard: () => {
    const { config, memories } = get();
    const homeCity = memories.find((m) => m.key === "home_city")?.content ?? "";
    const projectMappings = memories.find((m) => m.key === "project_city_map")?.content ?? "";
    const cardId = `card_profile_${Date.now()}`;
    set((state) => ({
      activeNav: "workbench",
      timeline: [
        ...state.timeline,
        {
          kind: "card",
          id: cardId,
          state: "pending",
          card: {
            card_id: cardId,
            tool_call_id: "manual_profile_setup",
            card_type: "profile_setup",
            title: "调整报销档案与归类偏好",
            payload: {
              name: config?.profile.name ?? "",
              department: config?.profile.department ?? "",
              title: config?.profile.title ?? "",
              buyerName: config?.company.buyer_name ?? "",
              buyerTaxId: config?.company.buyer_tax_id ?? "",
              homeCity,
              projectMappings,
            },
          },
        },
      ],
    }));
  },

  applyEvent: (event) =>
    set((state) => {
      switch (event.type) {
        case "RUN_STARTED":
          return { running: true, liveTurnTokens: 0 };
        case "RUN_FINISHED":
          return { running: false, timeline: finishAssistantMessage(state.timeline) };
        case "RUN_ERROR":
          return {
            running: false,
            timeline: [
              ...finishAssistantMessage(state.timeline),
              {
                kind: "assistant",
                id: `err_${Date.now()}`,
                text: `处理未完成：${event.message}`,
                streaming: false,
              },
            ],
          };
        case "TEXT_MESSAGE_START":
          return { timeline: startAssistantMessage(state.timeline, event.message_id) };
        case "TEXT_MESSAGE_CONTENT":
          return {
            liveTurnTokens: state.liveTurnTokens + Math.ceil(event.delta.length / 3),
            timeline: upsertAssistantDelta(state.timeline, event.message_id, event.delta),
          };
        case "TEXT_MESSAGE_END":
          return { timeline: finishAssistantMessage(state.timeline, event.message_id) };
        case "USAGE_UPDATE":
          return {
            sessionUsage: event.session_usage,
            liveTurnTokens: event.step_usage.total_tokens,
          };
        case "TOOL_CALL_START":
          return {
            timeline: [
              ...state.timeline,
              { kind: "tool", id: event.tool_call_id, toolName: event.tool_name, done: false },
            ],
          };
        case "TOOL_CALL_END":
          return {
            timeline: state.timeline.map((item) =>
              item.kind === "tool" && item.id === event.tool_call_id
                ? { ...item, done: true }
                : item,
            ),
          };
        case "STATE_SNAPSHOT":
          return applySnapshotPatch(state, event.snapshot);
        case "INTERACTIVE_CARD":
          return {
            running: false,
            timeline: [
              ...finishAssistantMessage(state.timeline),
              { kind: "card", id: event.card.card_id, card: event.card, state: "pending" },
            ],
          };
        default:
          return state;
      }
    }),

  updateInvoiceStatus: async (ids, status) => {
    if (ids.length === 0) return;
    set((s) => ({
      invoices: s.invoices.map((row) => (ids.includes(row.id) ? { ...row, status } : row)),
    }));
    if (!isLiveBackend()) return;
    try {
      const resp = await fetch("/api/invoices/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, status }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { invoices?: InvoiceRow[] };
        if (Array.isArray(data.invoices)) {
          set({ invoices: data.invoices });
        }
      }
    } catch {
      await get().hydrateFromBackend();
    }
  },

  startPrompt: async (prompt) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    set((s) => ({
      running: true,
      timeline: [...s.timeline, { kind: "user", id: `u_${Date.now()}`, text: trimmed }],
    }));
    try {
      await runAgentTurn(trimmed, (ev) => get().applyEvent(ev));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().applyEvent({ type: "RUN_ERROR", run_id: "ipc_err", message: msg });
    }
  },

  steerTurn: async (message) => {
    const trimmed = message.trim();
    if (!trimmed) return;
    set((s) => ({
      timeline: [...s.timeline, { kind: "user", id: `steer_${Date.now()}`, text: trimmed }],
    }));
    await steerActiveTurn(trimmed, "steer");
  },

  abortTurn: async () => {
    const ok = await abortActiveTurn("用户主动停止当前核验任务");
    if (!ok) {
      set({ running: false });
    }
  },

  handleCardAction: async (action, label) => {
    set((s) => ({
      invoices: isLiveBackend() ? s.invoices : applyCardMutation(s.invoices, action),
      previewMode: action.action === "preview_sheet" ? "sheet" : s.previewMode,
      timeline: s.timeline.map((item) =>
        item.kind === "card" && item.id === action.card_id
          ? { ...item, state: "resolved", resolutionLabel: label }
          : item,
      ),
    }));
    try {
      await sendCardAction(action, (ev) => get().applyEvent(ev));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().applyEvent({ type: "RUN_ERROR", run_id: "ipc_err", message: msg });
    }
  },
}));
