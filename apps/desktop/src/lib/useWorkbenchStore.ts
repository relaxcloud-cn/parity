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
  UploadedAttachment,
} from "../types/agui";
import { type InvoiceUpdatePatch, isTauriRuntime } from "./agentBridge";
import { INITIAL_DEMO_INVOICES } from "./demoStream";
import { createDataActions } from "./workbenchDataActions";
import { buildProfileCardItem, reduceAgUiEvent } from "./workbenchReducers";
import { createSessionActions } from "./workbenchSessionActions";

export type LedgerFilter = "all" | "pending" | "duplicate" | "confirmed";
export type PreviewMode = "invoice" | "sheet";
export type SheetTab = Exclude<InvoiceCategory, "needs_review">;

export interface WorkbenchStore {
  activeNav: NavSection;
  timeline: TimelineItem[];
  activeThreadId: string | null;
  activeSessionTitle: string;
  sessions: SessionSummary[];
  sessionUsage: TokenUsage;
  liveTurnTokens: number;
  contextTokens: number;
  contextWindowTokens: number;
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
  savePaperPrint: boolean;
  previewOriginalInvoiceIds: string[];
  pendingMentionInvoice: InvoiceRow | null;
  pendingSuggestionCount: number;
  inboxCount: number;
  running: boolean;
  sidebarCollapsed: boolean;
  setActiveNav: (nav: NavSection) => void;
  toggleSidebar: () => void;
  requestMentionInvoice: (row: InvoiceRow | null) => void;
  setConfig: (config: AppConfigSummary) => void;
  setDesktopStatus: (status: DesktopStatus) => void;
  setMemories: (memories: MemoryEntry[]) => void;
  setPendingSuggestionCount: (count: number) => void;
  refreshPendingSuggestions: () => Promise<void>;
  setInboxCount: (count: number) => void;
  refreshInboxCount: () => Promise<void>;
  setFilter: (filter: LedgerFilter) => void;
  selectInvoice: (id: string) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  setSheetTab: (tab: SheetTab) => void;
  setPrintModalOpen: (open: boolean) => void;
  setSavePaperPrint: (savePaper: boolean) => void;
  openPrintPreview: () => void;
  openOriginalPreview: (invoiceIds: string | string[]) => void;
  closeOriginalPreview: () => void;
  openInvoiceSheet: (category: InvoiceCategory) => void;
  hydrateFromBackend: () => Promise<void>;
  createNewSession: (title?: string) => Promise<void>;
  switchSession: (threadId: string) => Promise<void>;
  openBatch: (threadId: string) => Promise<void>;
  renameSession: (threadId: string, title: string) => Promise<boolean>;
  settleSession: (threadId: string, settled: boolean) => Promise<boolean>;
  deleteSession: (threadId: string) => Promise<boolean>;
  openProfileCard: () => void;
  saveMemoryRule: (key: string, content: string) => Promise<boolean>;
  deleteMemoryRule: (key: string) => Promise<boolean>;
  updateInvoiceStatus: (ids: string[], status: "submitted" | "confirmed") => Promise<void>;
  updateInvoice: (patch: InvoiceUpdatePatch) => Promise<boolean>;
  startPrompt: (prompt: string, attachments?: UploadedAttachment[]) => Promise<void>;
  steerTurn: (message: string, mode?: "steer" | "follow_up") => Promise<void>;
  abortTurn: () => Promise<void>;
  handleCardAction: (action: CardAction, label: string) => Promise<void>;
  applyEvent: (event: AgUiEvent) => void;
}

const initialInvoices = isTauriRuntime() ? [] : INITIAL_DEMO_INVOICES;
const EMPTY_USAGE: TokenUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

const VALID_NAVS: NavSection[] = [
  "batches",
  "inbox",
  "workbench",
  "approvals",
  "memory",
  "usage",
  "settings",
];

function readInitialNav(): NavSection {
  try {
    const param = new URLSearchParams(window.location.search).get("nav") as NavSection | null;
    if (param && VALID_NAVS.includes(param)) return param;
  } catch {
    // ignore
  }
  return "batches";
}

const SIDEBAR_KEY = "parity_sidebar_collapsed";
function readInitialSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  activeNav: readInitialNav(),
  sidebarCollapsed: readInitialSidebarCollapsed(),
  timeline: [],
  activeThreadId: null,
  activeSessionTitle: "当前报销核验",
  sessions: [],
  sessionUsage: EMPTY_USAGE,
  liveTurnTokens: 0,
  contextTokens: 0,
  contextWindowTokens: 64_000,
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
  savePaperPrint: true,
  previewOriginalInvoiceIds: [],
  pendingMentionInvoice: null,
  pendingSuggestionCount: 0,
  inboxCount: 0,
  running: false,

  setActiveNav: (activeNav) => set({ activeNav }),
  toggleSidebar: () =>
    set((s) => {
      const next = !s.sidebarCollapsed;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return { sidebarCollapsed: next };
    }),
  requestMentionInvoice: (pendingMentionInvoice) => set({ pendingMentionInvoice }),
  setConfig: (config) => set({ config }),
  setDesktopStatus: (desktopStatus) => set({ desktopStatus }),
  setMemories: (memories) => set({ memories }),
  setPendingSuggestionCount: (pendingSuggestionCount) => set({ pendingSuggestionCount }),
  refreshPendingSuggestions: async () => {
    try {
      const resp = await fetch("/api/memories/suggestions");
      if (!resp.ok) return;
      const data = (await resp.json()) as { suggestions?: unknown[] };
      if (Array.isArray(data.suggestions)) {
        set({ pendingSuggestionCount: data.suggestions.length });
      }
    } catch {
      // Ignore offline
    }
  },
  setInboxCount: (inboxCount) => set({ inboxCount }),
  refreshInboxCount: async () => {
    try {
      const resp = await fetch("/api/inbox");
      if (!resp.ok) return;
      const data = (await resp.json()) as { count?: number };
      if (typeof data.count === "number") {
        set({ inboxCount: data.count });
      }
    } catch {
      // Ignore offline
    }
  },
  setFilter: (filter) => set({ filter }),
  selectInvoice: (id) => set({ selectedInvoiceId: id, previewMode: "invoice" }),
  setPreviewMode: (previewMode) => set({ previewMode }),
  setSheetTab: (sheetTab) => set({ sheetTab }),
  setPrintModalOpen: (printModalOpen) => set({ printModalOpen }),
  setSavePaperPrint: (savePaperPrint) => set({ savePaperPrint }),
  openPrintPreview: () =>
    set({ activeNav: "workbench", previewMode: "sheet", printModalOpen: true }),
  openOriginalPreview: (invoiceIds) =>
    set({
      previewOriginalInvoiceIds: Array.isArray(invoiceIds)
        ? invoiceIds.filter(Boolean)
        : invoiceIds
          ? [invoiceIds]
          : [],
    }),
  closeOriginalPreview: () => set({ previewOriginalInvoiceIds: [] }),
  openInvoiceSheet: (category) =>
    set({
      previewMode: "sheet",
      sheetTab: category === "needs_review" ? "daily" : category,
    }),
  openProfileCard: () => {
    const { config, memories } = get();
    set((state) => ({
      activeNav: "workbench",
      timeline: [...state.timeline, buildProfileCardItem(config, memories)],
    }));
  },
  applyEvent: (event) => set((state) => reduceAgUiEvent(state, event) as Partial<WorkbenchStore>),

  ...createSessionActions(set, get),
  ...createDataActions(set, get),
}));
