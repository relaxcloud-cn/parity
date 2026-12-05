import { create } from "zustand";
import type {
  AgUiEvent,
  CardAction,
  InvoiceCategory,
  InvoiceRow,
  TimelineItem,
} from "../types/agui";
import { runAgentTurn, sendCardAction } from "./agentBridge";
import { INITIAL_DEMO_INVOICES } from "./demoStream";

export type LedgerFilter = "all" | "pending" | "duplicate" | "confirmed";
export type PreviewMode = "invoice" | "sheet";

interface WorkbenchStore {
  timeline: TimelineItem[];
  invoices: InvoiceRow[];
  filter: LedgerFilter;
  selectedInvoiceId: string | null;
  previewMode: PreviewMode;
  running: boolean;
  setFilter: (filter: LedgerFilter) => void;
  selectInvoice: (id: string) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  startPrompt: (prompt: string) => Promise<void>;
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

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  timeline: [],
  invoices: INITIAL_DEMO_INVOICES,
  filter: "all",
  selectedInvoiceId: "inv-03",
  previewMode: "invoice",
  running: false,

  setFilter: (filter) => set({ filter }),
  selectInvoice: (id) => set({ selectedInvoiceId: id, previewMode: "invoice" }),
  setPreviewMode: (previewMode) => set({ previewMode }),

  applyEvent: (event) =>
    set((state) => {
      switch (event.type) {
        case "RUN_STARTED":
          return { running: true };
        case "RUN_FINISHED":
        case "RUN_ERROR":
          return { running: false };
        case "TEXT_MESSAGE_CONTENT":
          return {
            timeline: [
              ...state.timeline,
              { kind: "assistant", id: event.message_id, text: event.delta },
            ],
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
        case "INTERACTIVE_CARD":
          return {
            running: false,
            timeline: [
              ...state.timeline,
              { kind: "card", id: event.card.card_id, card: event.card, state: "pending" },
            ],
          };
        default:
          return state;
      }
    }),

  startPrompt: async (prompt) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    set((s) => ({
      timeline: [...s.timeline, { kind: "user", id: `u_${Date.now()}`, text: trimmed }],
    }));
    await runAgentTurn(trimmed, (ev) => get().applyEvent(ev));
  },

  handleCardAction: async (action, label) => {
    set((s) => ({
      invoices: applyCardMutation(s.invoices, action),
      previewMode: action.action === "preview_sheet" ? "sheet" : s.previewMode,
      timeline: s.timeline.map((item) =>
        item.kind === "card" && item.id === action.card_id
          ? { ...item, state: "resolved", resolutionLabel: label }
          : item,
      ),
    }));
    await sendCardAction(action, (ev) => get().applyEvent(ev));
  },
}));
