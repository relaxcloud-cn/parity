export type CardType = "duplicate_alert" | "classify_confirm" | "print_packet" | "approval_confirm";

export type CardState = "pending" | "submitting" | "resolved" | "dismissed";

export type InvoiceCategory = "daily" | "travel" | "entertainment" | "needs_review";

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

export type AgUiEvent =
  | { type: "RUN_STARTED"; run_id: string; thread_id: string }
  | { type: "RUN_FINISHED"; run_id: string }
  | { type: "RUN_ERROR"; run_id: string; message: string }
  | { type: "TEXT_MESSAGE_CONTENT"; message_id: string; delta: string }
  | { type: "TOOL_CALL_START"; tool_call_id: string; tool_name: string }
  | { type: "TOOL_CALL_ARGS"; tool_call_id: string; args: Record<string, unknown> }
  | { type: "TOOL_CALL_END"; tool_call_id: string }
  | { type: "STATE_SNAPSHOT"; snapshot: Record<string, unknown> }
  | { type: "INTERACTIVE_CARD"; card: AgUiCard };

export interface InvoiceRow {
  id: string;
  serviceDate: string;
  vendor: string;
  description: string;
  amountYuan: string;
  category: InvoiceCategory;
  projectName?: string;
  status: InvoiceStatus;
  invoiceNumber?: string;
  hasItinerary?: boolean;
}

export type TimelineItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "tool"; id: string; toolName: string; done: boolean }
  | { kind: "card"; id: string; card: AgUiCard; state: CardState; resolutionLabel?: string };
