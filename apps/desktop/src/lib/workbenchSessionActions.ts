import type { StoreApi } from "zustand";
import type { CardAction, TimelineItem, TokenUsage, UploadedAttachment } from "../types/agui";
import {
  abortActiveTurn,
  createBackendSession,
  deleteBackendSession,
  fetchWorkbenchState,
  isLiveBackend,
  renameBackendSession,
  runAgentTurn,
  selectBackendSession,
  sendCardAction,
  settleBackendSession,
  steerActiveTurn,
  subscribeSessionStream,
} from "./agentBridge";
import type { WorkbenchStore } from "./useWorkbenchStore";
import { applyCardMutation, pickSelectedInvoiceId } from "./workbenchReducers";

const EMPTY_USAGE: TokenUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
let subscribedThreadId: string | null = null;

type StoreSet = StoreApi<WorkbenchStore>["setState"];
type StoreGet = StoreApi<WorkbenchStore>["getState"];

export function createSessionActions(set: StoreSet, get: StoreGet) {
  return {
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
          contextTokens: data.activeSession?.contextTokens ?? state.contextTokens,
          contextWindowTokens: data.activeSession?.contextWindowTokens ?? state.contextWindowTokens,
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

    createNewSession: async (title?: string) => {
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
        contextTokens: next.contextTokens ?? 0,
        contextWindowTokens: next.contextWindowTokens ?? 64_000,
        liveTurnTokens: 0,
      });
      await get().hydrateFromBackend();
    },

    switchSession: async (threadId: string) => {
      const next = await selectBackendSession(threadId);
      if (!next) return;
      set({
        activeThreadId: next.threadId,
        activeSessionTitle: next.title,
        timeline: next.timeline,
        sessionUsage: next.usage ?? EMPTY_USAGE,
        contextTokens: next.contextTokens ?? 0,
        contextWindowTokens: next.contextWindowTokens ?? 64_000,
        liveTurnTokens: 0,
      });
      await get().hydrateFromBackend();
    },

    openBatch: async (threadId: string) => {
      if (get().activeThreadId !== threadId) {
        await get().switchSession(threadId);
      }
      set({ activeNav: "workbench" });
    },

    renameSession: async (threadId: string, title: string) => {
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

    settleSession: async (threadId: string, settled: boolean) => {
      const updated = await settleBackendSession(threadId, settled);
      if (updated) {
        set({ sessions: updated });
        return true;
      }
      if (!isLiveBackend()) {
        set((s) => ({
          sessions: s.sessions.map((item) => {
            if (item.threadId !== threadId) return item;
            const { settledAt: _prev, ...rest } = item;
            return settled
              ? { ...rest, status: "settled", settledAt: new Date().toISOString().slice(0, 10) }
              : { ...rest, status: "active" };
          }),
        }));
        return true;
      }
      return false;
    },

    deleteSession: async (threadId: string) => {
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

    startPrompt: async (prompt: string, attachments: UploadedAttachment[] = []) => {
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

    steerTurn: async (message: string, mode: "steer" | "follow_up" = "steer") => {
      const trimmed = message.trim();
      if (!trimmed) return;
      set((s) => ({
        timeline: [...s.timeline, { kind: "user", id: `${mode}_${Date.now()}`, text: trimmed }],
      }));
      const steered = await steerActiveTurn(trimmed, mode);
      if (!steered) {
        set({ running: true });
        try {
          await runAgentTurn(trimmed, (ev) => get().applyEvent(ev), []);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          get().applyEvent({ type: "RUN_ERROR", run_id: "ipc_err", message: msg });
        }
      }
    },

    abortTurn: async () => {
      const ok = await abortActiveTurn("用户主动停止当前核验任务");
      if (!ok) {
        set({ running: false });
      }
    },

    handleCardAction: async (action: CardAction, label: string) => {
      set((s) => ({
        running: action.action === "preview_sheet" ? s.running : true,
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
  };
}
