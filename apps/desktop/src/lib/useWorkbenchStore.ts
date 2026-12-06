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
  ReimbursedRecord,
  SessionSummary,
  TimelineItem,
  TokenUsage,
} from "../types/agui";
import {
  type InvoiceUpdatePatch,
  abortActiveTurn,
  createBackendSession,
  deleteBackendSession,
  fetchWorkbenchState,
  isLiveBackend,
  isTauriRuntime,
  renameBackendSession,
  runAgentTurn,
  selectBackendSession,
  sendCardAction,
  steerActiveTurn,
  subscribeSessionStream,
  updateInvoiceDetails,
} from "./agentBridge";

let subscribedThreadId: string | null = null;
import { INITIAL_DEMO_INVOICES } from "./demoStream";
import {
  applyCardMutation,
  applyInvoicePatch,
  buildProfileCardItem,
  pickSelectedInvoiceId,
  reduceAgUiEvent,
} from "./workbenchReducers";

export type LedgerFilter = "all" | "pending" | "duplicate" | "confirmed";
export type PreviewMode = "invoice" | "sheet";
export type SheetTab = Exclude<InvoiceCategory, "needs_review">;

interface WorkbenchStore {
  activeNav: NavSection;
  timeline: TimelineItem[];
  activeThreadId: string | null;
  activeSessionTitle: string;
  sessions: SessionSummary[];
  sessionUsage: TokenUsage;
  liveTurnTokens: number;
  invoices: InvoiceRow[];
  reimbursedLedger: ReimbursedRecord[];
  config: AppConfigSummary | null;
  memories: MemoryEntry[];
  artifacts: ArtifactFile[];
  desktopStatus: DesktopStatus | null;
  filter: LedgerFilter;
  selectedInvoiceId: string | null;
  previewMode: PreviewMode;
  sheetTab: SheetTab;
  printModalOpen: boolean;
  previewOriginalInvoiceId: string | null;
  running: boolean;
  setActiveNav: (nav: NavSection) => void;
  setDesktopStatus: (status: DesktopStatus) => void;
  setMemories: (memories: MemoryEntry[]) => void;
  setFilter: (filter: LedgerFilter) => void;
  selectInvoice: (id: string) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  setSheetTab: (tab: SheetTab) => void;
  setPrintModalOpen: (open: boolean) => void;
  openPrintPreview: () => void;
  openOriginalPreview: (invoiceId: string) => void;
  closeOriginalPreview: () => void;
  openInvoiceSheet: (category: InvoiceCategory) => void;
  hydrateFromBackend: () => Promise<void>;
  createNewSession: (title?: string) => Promise<void>;
  switchSession: (threadId: string) => Promise<void>;
  openBatch: (threadId: string) => Promise<void>;
  renameSession: (threadId: string, title: string) => Promise<boolean>;
  deleteSession: (threadId: string) => Promise<boolean>;
  openProfileCard: () => void;
  saveMemoryRule: (key: string, content: string) => Promise<boolean>;
  deleteMemoryRule: (key: string) => Promise<boolean>;
  updateInvoiceStatus: (ids: string[], status: "submitted" | "confirmed") => Promise<void>;
  updateInvoice: (patch: InvoiceUpdatePatch) => Promise<boolean>;
  startPrompt: (
    prompt: string,
    attachments?: import("../types/agui").UploadedAttachment[],
  ) => Promise<void>;
  steerTurn: (message: string) => Promise<void>;
  abortTurn: () => Promise<void>;
  handleCardAction: (action: CardAction, label: string) => Promise<void>;
  applyEvent: (event: AgUiEvent) => void;
}

const initialInvoices = isTauriRuntime() ? [] : INITIAL_DEMO_INVOICES;

const EMPTY_USAGE: TokenUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  activeNav: "batches",
  timeline: [],
  activeThreadId: null,
  activeSessionTitle: "当前报销核验",
  sessions: [],
  sessionUsage: EMPTY_USAGE,
  liveTurnTokens: 0,
  invoices: initialInvoices,
  reimbursedLedger: [],
  config: null,
  memories: [],
  artifacts: [],
  desktopStatus: null,
  filter: "all",
  selectedInvoiceId: initialInvoices[0]?.id ?? null,
  previewMode: "invoice",
  sheetTab: "daily",
  printModalOpen: false,
  previewOriginalInvoiceId: null,
  running: false,

  setActiveNav: (activeNav) => set({ activeNav }),
  setDesktopStatus: (desktopStatus) => set({ desktopStatus }),
  setMemories: (memories) => set({ memories }),
  setFilter: (filter) => set({ filter }),
  selectInvoice: (id) => set({ selectedInvoiceId: id, previewMode: "invoice" }),
  setPreviewMode: (previewMode) => set({ previewMode }),
  setSheetTab: (sheetTab) => set({ sheetTab }),
  setPrintModalOpen: (printModalOpen) => set({ printModalOpen }),
  openPrintPreview: () =>
    set({ activeNav: "workbench", previewMode: "sheet", printModalOpen: true }),
  openOriginalPreview: (invoiceId) => set({ previewOriginalInvoiceId: invoiceId }),
  closeOriginalPreview: () => set({ previewOriginalInvoiceId: null }),
  openInvoiceSheet: (category) =>
    set({
      previewMode: "sheet",
      sheetTab: category === "needs_review" ? "daily" : category,
    }),

  hydrateFromBackend: async () => {
    try {
      const data = await fetchWorkbenchState();
      if (!data) return;
      set((state) => ({
        invoices: data.invoices,
        reimbursedLedger: data.reimbursedLedger ?? state.reimbursedLedger,
        desktopStatus: data.status,
        config: data.config ?? state.config,
        memories: data.memories ?? state.memories,
        artifacts: data.artifacts ?? state.artifacts,
        activeThreadId: data.activeSession?.threadId ?? state.activeThreadId,
        activeSessionTitle: data.activeSession?.title ?? state.activeSessionTitle,
        timeline: data.activeSession ? data.activeSession.timeline : state.timeline,
        sessionUsage: data.activeSession?.usage ?? state.sessionUsage,
        sessions: data.sessions ?? state.sessions,
        selectedInvoiceId: pickSelectedInvoiceId(state.selectedInvoiceId, data.invoices),
      }));
      const activeSession = data.activeSession;
      if (
        activeSession?.isRunning &&
        !get().running &&
        subscribedThreadId !== activeSession.threadId
      ) {
        const tid = activeSession.threadId;
        subscribedThreadId = tid;
        set({ running: true });
        void subscribeSessionStream(tid, (ev) => get().applyEvent(ev)).finally(() => {
          if (subscribedThreadId === tid) subscribedThreadId = null;
        });
      }
    } catch {
      // 非本地服务环境时静默保持演示模式
    }
  },

  createNewSession: async (title) => {
    const next = await createBackendSession(title);
    if (!next) {
      set({ timeline: [], invoices: [], activeNav: "workbench" });
      return;
    }
    set({
      activeNav: "workbench",
      activeThreadId: next.threadId,
      activeSessionTitle: next.title,
      timeline: next.timeline,
      invoices: [],
      selectedInvoiceId: null,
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
    await get().hydrateFromBackend();
  },

  openBatch: async (threadId) => {
    if (get().activeThreadId !== threadId) {
      await get().switchSession(threadId);
    }
    set({ activeNav: "workbench" });
  },

  renameSession: async (threadId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return false;
    const ok = await renameBackendSession(threadId, trimmed);
    if (!ok) return false;
    set((s) => ({
      activeSessionTitle: s.activeThreadId === threadId ? trimmed : s.activeSessionTitle,
      sessions: s.sessions.map((item) =>
        item.threadId === threadId ? { ...item, title: trimmed } : item,
      ),
    }));
    return true;
  },

  deleteSession: async (threadId) => {
    const res = await deleteBackendSession(threadId);
    if (!res) return false;
    set((s) => ({
      sessions: res.sessions,
      reimbursedLedger: res.reimbursedLedger,
      invoices: res.invoices,
      selectedInvoiceId: pickSelectedInvoiceId(s.selectedInvoiceId, res.invoices),
      activeThreadId: res.activeSession.threadId,
      activeSessionTitle: res.activeSession.title,
      timeline: res.activeSession.timeline,
      sessionUsage: res.activeSession.usage ?? EMPTY_USAGE,
      liveTurnTokens: 0,
    }));
    return true;
  },

  openProfileCard: () => {
    const { config, memories } = get();
    set((state) => ({
      activeNav: "workbench",
      timeline: [...state.timeline, buildProfileCardItem(config, memories)],
    }));
  },

  applyEvent: (event) => set((state) => reduceAgUiEvent(state, event) as Partial<WorkbenchStore>),

  saveMemoryRule: async (key, content) => {
    const trimmedKey = key.trim();
    const trimmedContent = content.trim();
    if (!trimmedKey || !trimmedContent) return false;
    if (!isLiveBackend()) {
      set((s) => ({
        memories: [
          ...s.memories.filter((m) => m.key !== trimmedKey),
          { key: trimmedKey, content: trimmedContent, updated_at: new Date().toISOString() },
        ],
      }));
      return true;
    }
    const resp = await fetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: trimmedKey, content: trimmedContent }),
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { memories?: MemoryEntry[] };
    if (Array.isArray(data.memories)) set({ memories: data.memories });
    return true;
  },

  deleteMemoryRule: async (key) => {
    if (!isLiveBackend()) {
      set((s) => ({ memories: s.memories.filter((m) => m.key !== key) }));
      return true;
    }
    const resp = await fetch(`/api/memories/${encodeURIComponent(key)}`, { method: "DELETE" });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { memories?: MemoryEntry[] };
    if (Array.isArray(data.memories)) set({ memories: data.memories });
    return true;
  },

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
        const data = (await resp.json()) as {
          invoices?: InvoiceRow[];
          reimbursedLedger?: ReimbursedRecord[];
          sessions?: SessionSummary[];
        };
        set((s) => ({
          invoices: Array.isArray(data.invoices) ? data.invoices : s.invoices,
          reimbursedLedger: Array.isArray(data.reimbursedLedger)
            ? data.reimbursedLedger
            : s.reimbursedLedger,
          sessions: Array.isArray(data.sessions) ? data.sessions : s.sessions,
        }));
      }
    } catch {
      await get().hydrateFromBackend();
    }
  },

  updateInvoice: async (patch) => {
    set((s) => ({
      invoices: s.invoices.map((row) => applyInvoicePatch(row, patch)),
    }));
    if (!isLiveBackend()) return true;
    const updated = await updateInvoiceDetails(patch);
    if (updated) {
      set({ invoices: updated });
      return true;
    }
    await get().hydrateFromBackend();
    return false;
  },

  startPrompt: async (prompt, attachments = []) => {
    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;
    const effectiveText = trimmed || "请核验并整理以上上传的票据/图片";
    const userItem: TimelineItem =
      attachments.length > 0
        ? { kind: "user", id: `u_${Date.now()}`, text: effectiveText, attachments }
        : { kind: "user", id: `u_${Date.now()}`, text: effectiveText };
    set((s) => ({
      running: true,
      timeline: [...s.timeline, userItem],
    }));
    try {
      await runAgentTurn(effectiveText, (ev) => get().applyEvent(ev), attachments);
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
