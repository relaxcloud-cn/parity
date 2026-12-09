import type { EventType } from "@ag-ui/core";

export type CardType =
  | "profile_setup"
  | "batch_kickoff"
  | "feishu_auth"
  | "fx_confirm"
  | "duplicate_alert"
  | "classify_confirm"
  | "print_packet"
  | "approval_confirm"
  | "habit_change_proposal"
  | "substitute_match";

export type NavSection =
  | "batches"
  | "inbox"
  | "workbench"
  | "approvals"
  | "memory"
  | "usage"
  | "settings";

export type CardState = "pending" | "submitting" | "resolved" | "dismissed";

export type InvoiceCategory = "daily" | "travel" | "entertainment" | "needs_review";

export type InvoiceRole = "normal" | "uninvoiced_expense" | "substitute";

export type SubstituteAmountMode = "actual_paid" | "ticket_face";

export type InvoiceStatus =
  | "pending"
  | "duplicate_suspected"
  | "skipped_duplicate"
  | "needs_input"
  | "confirmed"
  | "submitted";

export interface AgUiCard {
  card_id: string;
  tool_call_id: string;
  card_type: CardType;
  title: string;
  payload: Record<string, unknown>;
}

export interface CardAction {
  card_id: string;
  action: string;
  payload: Record<string, unknown>;
}

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated?: boolean;
}

/** 标准 AG-UI 事件协议（对齐 `@ag-ui/core` EventType + 本项目交互卡片与用量扩展） */
export type AgUiEvent =
  | { type: `${EventType.RUN_STARTED}`; run_id: string; thread_id: string }
  | { type: `${EventType.RUN_FINISHED}`; run_id: string }
  | { type: `${EventType.RUN_ERROR}`; run_id: string; message: string }
  | { type: `${EventType.TEXT_MESSAGE_START}`; message_id: string; role: string }
  | { type: `${EventType.TEXT_MESSAGE_CONTENT}`; message_id: string; delta: string }
  | { type: `${EventType.TEXT_MESSAGE_END}`; message_id: string }
  | { type: `${EventType.TOOL_CALL_START}`; tool_call_id: string; tool_name: string }
  | { type: `${EventType.TOOL_CALL_ARGS}`; tool_call_id: string; args: Record<string, unknown> }
  | { type: `${EventType.TOOL_CALL_END}`; tool_call_id: string }
  | { type: `${EventType.STATE_SNAPSHOT}`; snapshot: Record<string, unknown> }
  | {
      type: "USAGE_UPDATE";
      run_id: string;
      step_usage: TokenUsage;
      session_usage: TokenUsage;
    }
  | { type: "INTERACTIVE_CARD"; card: AgUiCard };

export interface InvoiceRow {
  id: string;
  serviceDate: string;
  vendor: string;
  description: string;
  amountYuan: string;
  category: InvoiceCategory;
  expenseType?: string;
  projectName?: string;
  status: InvoiceStatus;
  invoiceNumber?: string;
  hasItinerary?: boolean;
  extraAttachmentCount?: number;
  role?: InvoiceRole;
  ticketFaceYuan?: string;
  actualPaidYuan?: string;
  substituteAmountMode?: SubstituteAmountMode;
  substituteLinked?: boolean;
  sourceUrl?: string;
  hasOriginalFile?: boolean;
  approvalInstanceId?: string;
}

export interface DesktopStatus {
  hasLlm: boolean;
  hasFeishuMail: boolean;
  hasMailSource?: boolean;
  hasFeishuApproval: boolean;
  dbPath: string;
  llmModel?: string;
  visionSupport?: "supported" | "unsupported" | "auto";
}

export interface WorkflowPreferences {
  useFeishuApproval: boolean;
  needPaperSheet: boolean;
  defaultPrintLayout: "2-up" | "1-up";
  defaultPrintInterleaved: boolean;
  defaultFxMode: "rate" | "actual";
  enableSubstituteInvoices: boolean;
}

export const DEFAULT_WORKFLOW_PREFERENCES: WorkflowPreferences = {
  useFeishuApproval: true,
  needPaperSheet: true,
  defaultPrintLayout: "2-up",
  defaultPrintInterleaved: true,
  defaultFxMode: "rate",
  enableSubstituteInvoices: true,
};

export interface AppConfigSummary {
  profile: { name: string; department: string; title: string };
  company: { buyer_name: string; buyer_tax_id: string };
  allowed_download_domains?: string[];
  workflow?: WorkflowPreferences;
}

export interface MemoryEntry {
  key: string;
  content: string;
  updated_at: string;
}

export interface ArtifactFile {
  name: string;
  kind: "html" | "xlsx" | "zip" | "pdf";
  url: string;
}

export interface SessionSummary {
  threadId: string;
  title: string;
  status: string;
  updatedAt: string;
  settledAt?: string;
  invoiceCount?: number;
  confirmedCount?: number;
  submittedCount?: number;
  totalAmountYuan?: string;
}

export interface ReimbursedRecord {
  id: string;
  source: string;
  title: string;
  summary: string;
  amountYuan: string;
  status: string;
  submittedAt: string;
  serviceDate?: string;
  category?: InvoiceCategory;
  projectName?: string;
  invoiceNumber?: string;
  batchId?: string;
  batchTitle?: string;
  fileUrl?: string;
}

export interface ActiveSessionPayload {
  threadId: string;
  title: string;
  timeline: TimelineItem[];
  usage?: TokenUsage;
  contextTokens?: number;
  contextWindowTokens?: number;
  isRunning?: boolean;
}

export interface LiveRunSnapshot {
  active: boolean;
  agentId?: string;
  runId: string | null;
  threadId: string | null;
  model: string;
  promptPreview: string;
  currentPhase: string;
  toolCalls: string[];
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  startedAt: string | null;
  elapsedMs: number;
}

export interface AgentNodeTelemetry {
  id: string;
  name: string;
  role: string;
  status: "running" | "idle" | string;
  currentPhase: string;
  runs: number;
  errors: number;
  totalTokens: number;
  avgDurationMs: number;
  lastActiveAt: string | null;
}

export interface ServiceChannelTelemetry {
  id: string;
  name: string;
  subtitle: string;
  status: "active" | "ready" | "standby" | "unconfigured" | string;
  statusLabel: string;
}

export interface DailyUsageBucket {
  date: string;
  totalTokens: number;
  runs: number;
  toolCalls: number;
}

export interface UsageRunRecord {
  runId: string;
  threadId: string;
  agentId?: string;
  agentName?: string;
  model: string;
  status: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  toolCallsCount: number;
  durationMs: number;
  startedAt: string;
  endedAt: string;
}

export interface UsageOverviewPayload {
  liveRun: LiveRunSnapshot;
  summary: {
    todayTokens: number;
    last30dTokens: number;
    totalRuns: number;
    errorRuns?: number;
    avgDurationMs: number;
  };
  agents?: AgentNodeTelemetry[];
  channels?: ServiceChannelTelemetry[];
  dailyHeatmap: DailyUsageBucket[];
  recentRuns: UsageRunRecord[];
}

export interface WorkbenchInitPayload {
  invoices: InvoiceRow[];
  reimbursedLedger?: ReimbursedRecord[];
  status: DesktopStatus;
  config?: AppConfigSummary;
  memories?: MemoryEntry[];
  artifacts?: ArtifactFile[];
  activeSession?: ActiveSessionPayload;
  sessions?: SessionSummary[];
}

export interface UploadedAttachment {
  path: string;
  filename: string;
  isImage: boolean;
  url: string;
  sizeBytes?: number;
}

export type TimelineItem =
  | { kind: "user"; id: string; text: string; attachments?: UploadedAttachment[] }
  | { kind: "assistant"; id: string; text: string; streaming?: boolean }
  | {
      kind: "tool";
      id: string;
      toolName: string;
      done: boolean;
      detail?: string;
      startedAt?: number;
      finishedAt?: number;
    }
  | { kind: "card"; id: string; card: AgUiCard; state: CardState; resolutionLabel?: string };
