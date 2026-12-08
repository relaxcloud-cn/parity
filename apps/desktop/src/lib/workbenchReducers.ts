import type {
  AgUiEvent,
  AppConfigSummary,
  ArtifactFile,
  CardAction,
  InvoiceCategory,
  InvoiceRow,
  MemoryEntry,
  ReimbursedRecord,
  SessionSummary,
  TimelineItem,
  TokenUsage,
} from "../types/agui";
import { resolveBackendUrl } from "./backendUrl";
import { summarizeToolArgs } from "./toolDisplay";

export function applyCardMutation(invoices: InvoiceRow[], action: CardAction): InvoiceRow[] {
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

export function upsertAssistantDelta(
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

export function startAssistantMessage(timeline: TimelineItem[], messageId: string): TimelineItem[] {
  if (timeline.some((item) => item.kind === "assistant" && item.id === messageId)) return timeline;
  return [...timeline, { kind: "assistant", id: messageId, text: "", streaming: true }];
}

export function finishAssistantMessage(
  timeline: TimelineItem[],
  messageId?: string,
): TimelineItem[] {
  return timeline.map((item) =>
    item.kind === "assistant" && (!messageId || item.id === messageId)
      ? { ...item, streaming: false }
      : item,
  );
}

export function applySnapshotPatch(
  selectedInvoiceId: string | null,
  snapshot: Record<string, unknown>,
): {
  invoices?: InvoiceRow[];
  reimbursedLedger?: ReimbursedRecord[];
  sessions?: SessionSummary[];
  selectedInvoiceId?: string | null;
  memories?: MemoryEntry[];
  artifacts?: ArtifactFile[];
  config?: AppConfigSummary;
} {
  const patch: {
    invoices?: InvoiceRow[];
    reimbursedLedger?: ReimbursedRecord[];
    sessions?: SessionSummary[];
    selectedInvoiceId?: string | null;
    memories?: MemoryEntry[];
    artifacts?: ArtifactFile[];
    config?: AppConfigSummary;
  } = {};
  if (Array.isArray(snapshot.invoices)) {
    const nextInvoices = snapshot.invoices as InvoiceRow[];
    patch.invoices = nextInvoices;
    patch.selectedInvoiceId = pickSelectedInvoiceId(selectedInvoiceId, nextInvoices);
  }
  if (Array.isArray(snapshot.reimbursedLedger)) {
    patch.reimbursedLedger = snapshot.reimbursedLedger as ReimbursedRecord[];
  }
  if (Array.isArray(snapshot.sessions)) {
    patch.sessions = snapshot.sessions as SessionSummary[];
  }
  if (Array.isArray(snapshot.memories)) {
    patch.memories = snapshot.memories as MemoryEntry[];
  }
  if (Array.isArray(snapshot.artifacts)) {
    patch.artifacts = (snapshot.artifacts as ArtifactFile[]).map((art) => ({
      ...art,
      url: resolveBackendUrl(art.url),
    }));
  }
  if (snapshot.config && typeof snapshot.config === "object") {
    patch.config = snapshot.config as AppConfigSummary;
  }
  return patch;
}

export function buildProfileCardItem(
  config: AppConfigSummary | null,
  memories: MemoryEntry[],
): TimelineItem {
  const homeCity = memories.find((m) => m.key === "home_city")?.content ?? "";
  const projectMappings = memories.find((m) => m.key === "project_city_map")?.content ?? "";
  const cardId = `card_profile_${Date.now()}`;
  return {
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
  };
}

export function applyInvoicePatch(
  row: InvoiceRow,
  patch: {
    id: string;
    category?: InvoiceCategory;
    status?: InvoiceRow["status"];
    projectName?: string;
    description?: string;
    vendor?: string;
    role?: InvoiceRow["role"];
  },
): InvoiceRow {
  if (row.id !== patch.id) return row;
  const { projectName: prevProject, ...rest } = row;
  const nextProject =
    patch.projectName !== undefined ? patch.projectName.trim() : (prevProject ?? "");
  return {
    ...rest,
    category: patch.category ?? row.category,
    status: patch.status ?? row.status,
    description: patch.description ?? row.description,
    vendor: patch.vendor ?? row.vendor,
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(nextProject ? { projectName: nextProject } : {}),
  };
}

export function pickSelectedInvoiceId(
  currentId: string | null,
  invoices: InvoiceRow[],
): string | null {
  if (currentId && invoices.some((i) => i.id === currentId && i.status !== "skipped_duplicate")) {
    return currentId;
  }
  return invoices.find((i) => i.status !== "skipped_duplicate")?.id ?? null;
}

export interface EventReducerState {
  running: boolean;
  liveTurnTokens: number;
  sessionUsage: TokenUsage;
  timeline: TimelineItem[];
  selectedInvoiceId: string | null;
}

export function reduceAgUiEvent(
  state: EventReducerState,
  event: AgUiEvent,
): Record<string, unknown> {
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
        ...(event.step_usage.prompt_tokens > 0
          ? { contextTokens: event.step_usage.prompt_tokens }
          : {}),
      };
    case "TOOL_CALL_START": {
      const exists = state.timeline.some(
        (item) => item.kind === "tool" && item.id === event.tool_call_id,
      );
      if (exists) return {};
      return {
        timeline: [
          ...state.timeline,
          {
            kind: "tool",
            id: event.tool_call_id,
            toolName: event.tool_name,
            done: false,
            startedAt: Date.now(),
          },
        ],
      };
    }
    case "TOOL_CALL_ARGS":
      return {
        timeline: state.timeline.map((item) => {
          if (item.kind !== "tool" || item.id !== event.tool_call_id) return item;
          const detail = summarizeToolArgs(item.toolName, event.args);
          return detail ? { ...item, detail } : item;
        }),
      };
    case "TOOL_CALL_END": {
      const finishedTool = state.timeline.find(
        (item) => item.kind === "tool" && item.id === event.tool_call_id,
      );
      const openSheet =
        finishedTool?.kind === "tool" && finishedTool.toolName === "render_print_packet";
      return {
        ...(openSheet ? { previewMode: "sheet" as const } : {}),
        timeline: state.timeline.map((item) =>
          item.kind === "tool" && item.id === event.tool_call_id
            ? { ...item, done: true, finishedAt: Date.now() }
            : item,
        ),
      };
    }
    case "STATE_SNAPSHOT":
      return applySnapshotPatch(state.selectedInvoiceId, event.snapshot);
    case "INTERACTIVE_CARD":
      return {
        running: false,
        timeline: [
          ...finishAssistantMessage(state.timeline),
          { kind: "card", id: event.card.card_id, card: event.card, state: "pending" },
        ],
      };
    default:
      return {};
  }
}

export function reduceTimelineEvent(timeline: TimelineItem[], ev: AgUiEvent): TimelineItem[] {
  const patch = reduceAgUiEvent(
    {
      running: true,
      liveTurnTokens: 0,
      sessionUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      timeline,
      selectedInvoiceId: null,
    },
    ev,
  );
  return Array.isArray(patch.timeline) ? (patch.timeline as TimelineItem[]) : timeline;
}
