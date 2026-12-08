import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { ArrowUp, FileText, Loader2, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { streamInboxChat } from "../../lib/inboxApi";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../../lib/uploadApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiEvent, InvoiceRow, UploadedAttachment } from "../../types/agui";
import { MarkdownContent } from "../MarkdownContent";
import {
  type InboxQuickAction,
  InboxQuickActionsPanel,
  buildInboxQuickActions,
} from "./InboxQuickActions";

const TOOL_LABELS: Record<string, string> = {
  inspect_file: "解析票据原件",
  fetch_url: "下载电子发票",
  ledger_query: "查看待报销票夹",
  ledger_upsert: "整理并存入票夹",
  dedup_check: "防重核验",
  fx_convert: "汇率折算",
  web_search: "核验商户信息",
  mail_list_accounts: "检查邮箱账号",
  mail_search: "检索邮箱发票",
  mail_read: "下载邮件附件",
};

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments?: UploadedAttachment[];
}

function appendAssistantDelta(prev: ChatMsg[], id: string, delta: string): ChatMsg[] {
  return prev.map((m) => (m.id === id ? { ...m, content: m.content + delta } : m));
}

function setAssistantText(prev: ChatMsg[], id: string, content: string): ChatMsg[] {
  return prev.map((m) => (m.id === id ? { ...m, content } : m));
}

function dispatchInboxEvent(
  ev: AgUiEvent,
  assistantId: string,
  setMessages: React.Dispatch<React.SetStateAction<ChatMsg[]>>,
  setActiveTool: (label: string | null) => void,
  onInboxUpdated: (invoices: InvoiceRow[]) => void,
) {
  if (ev.type === "TEXT_MESSAGE_CONTENT") {
    setMessages((prev) => appendAssistantDelta(prev, assistantId, ev.delta));
  } else if (ev.type === "TOOL_CALL_START") {
    setActiveTool(TOOL_LABELS[ev.tool_name] ?? "整理票据");
  } else if (ev.type === "TOOL_CALL_END") {
    setActiveTool(null);
  } else if (ev.type === "STATE_SNAPSHOT" && Array.isArray(ev.snapshot.inboxInvoices)) {
    onInboxUpdated(ev.snapshot.inboxInvoices as InvoiceRow[]);
  } else if (ev.type === "RUN_ERROR") {
    setMessages((prev) => setAssistantText(prev, assistantId, `整理未完成：${ev.message}`));
  }
}

interface Props {
  invoices: InvoiceRow[];
  onInboxUpdated: (invoices: InvoiceRow[]) => void;
  incomingUploads: UploadedAttachment[];
  onClearIncoming: () => void;
}

const WELCOME_MSG: ChatMsg = {
  id: "welcome",
  role: "assistant",
  content:
    "把发票 PDF/OFD、付款截图、开票二维码或发票链接直接拖进页面或 `Ctrl+V` 粘贴即可。也可以直接点下方快捷操作让我帮你收票、配对和核查：",
};

export function InboxAgentChat({
  invoices,
  onInboxUpdated,
  incomingUploads,
  onClearIncoming,
}: Props) {
  const desktopStatus = useWorkbenchStore((s) => s.desktopStatus);
  const hasMail = Boolean(desktopStatus?.hasMailSource || desktopStatus?.hasFeishuMail);
  const [messages, setMessages] = useState<ChatMsg[]>([WELCOME_MSG]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [uploadMode, setUploadMode] = useState<"attach" | "auto_ingest" | "auto_proof">("attach");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const quickActions = useMemo(
    () => buildInboxQuickActions(invoices, hasMail),
    [invoices, hasMail],
  );

  const sendTurn = useCallback(
    async (text: string, files: UploadedAttachment[]) => {
      const trimmed = text.trim();
      if ((!trimmed && files.length === 0) || busy) return;
      const prompt = trimmed || "请解析刚刚放入票夹的票据或截图，完成配对、防重并整理入夹";
      const userMsg: ChatMsg = {
        id: `u_${Date.now()}`,
        role: "user",
        content: prompt,
        ...(files.length > 0 ? { attachments: files } : {}),
      };
      const assistantId = `a_${Date.now() + 1}`;
      const history = [...messages, userMsg];
      setMessages([...history, { id: assistantId, role: "assistant", content: "" }]);
      setInput("");
      setAttachments([]);
      setBusy(true);
      setActiveTool(null);

      try {
        await streamInboxChat(
          history.map((m) => ({ role: m.role, content: m.content })),
          files,
          (ev) => dispatchInboxEvent(ev, assistantId, setMessages, setActiveTool, onInboxUpdated),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "票夹助手暂时不可用";
        setMessages((prev) => setAssistantText(prev, assistantId, `整理未完成：${msg}`));
      } finally {
        setBusy(false);
        setActiveTool(null);
      }
    },
    [busy, messages, onInboxUpdated],
  );

  useEffect(() => {
    if (incomingUploads.length > 0 && !busy) {
      const batch = [...incomingUploads];
      onClearIncoming();
      void sendTurn("请解析刚刚放入票夹的文件或截图，自动配对行程单/付款截图并防重入夹", batch);
    }
  }, [incomingUploads, busy, onClearIncoming, sendTurn]);

  const msgCount = messages.length;
  useEffect(() => {
    const el = scrollRef.current;
    if (el && msgCount > 0) el.scrollTop = el.scrollHeight;
  }, [msgCount]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const mode = uploadMode;
    setUploadMode("attach");
    const uploaded = await uploadLocalFiles(files);
    if (fileRef.current) fileRef.current.value = "";
    if (uploaded.length === 0) return;
    if (mode === "auto_ingest") {
      void sendTurn("请解析刚刚上传的票据或截图，完成防重核验并整理存入待报销票夹", uploaded);
    } else if (mode === "auto_proof") {
      void sendTurn(
        "请把刚刚上传的付款截图或行程单自动匹配并挂到票夹中对应的原票据上，不要新建重复票据",
        uploaded,
      );
    } else {
      setAttachments((prev) => [...prev, ...uploaded]);
    }
  };

  const handleQuickAction = (act: InboxQuickAction) => {
    if (act.kind === "prompt" && act.prompt) {
      void sendTurn(act.prompt, attachments);
    } else if (act.kind === "upload") {
      setUploadMode("auto_ingest");
      fileRef.current?.click();
    } else if (act.kind === "upload_proof") {
      setUploadMode("auto_proof");
      fileRef.current?.click();
    } else if (act.kind === "focus_link") {
      setInput("请帮我下载并解析这条电子发票链接存入票夹：");
      textareaRef.current?.focus();
    }
  };

  const isFresh = messages.length <= 1;

  return (
    <Card padding={0} height="100%" elevation="low">
      <VStack height="100%" style={{ overflow: "hidden" }}>
        <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={3}>
          <HStack vAlign="center" gap={2}>
            <Sparkles size={15} className="text-accent" />
            <Text type="label" weight="semibold">
              票夹整理助手
            </Text>
          </HStack>
          {messages.length > 1 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setMessages([WELCOME_MSG])}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              清空会话
            </button>
          ) : (
            <Text type="supporting" color="secondary">
              常驻收票管家
            </Text>
          )}
        </HStack>
        <Divider />

        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === "user"
                  ? "ml-8 rounded-2xl rounded-tr-sm bg-accent-muted/80 px-3.5 py-2.5 text-[12.5px] text-primary"
                  : "mr-4 rounded-2xl rounded-tl-sm border border-border bg-card px-3.5 py-2.5 text-[12.5px] text-primary"
              }
            >
              {m.attachments && m.attachments.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {m.attachments.map((att) => (
                    <span
                      key={att.path}
                      className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] text-secondary"
                    >
                      📎 {att.filename}
                    </span>
                  ))}
                </div>
              )}
              {m.content ? (
                <MarkdownContent content={m.content} />
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[12px] text-secondary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {activeTool ? `正在${activeTool}…` : "正在整理票夹…"}
                </span>
              )}
            </div>
          ))}
          {isFresh && (
            <InboxQuickActionsPanel
              actions={quickActions}
              compact={false}
              disabled={busy}
              onTrigger={handleQuickAction}
            />
          )}
        </div>

        {!isFresh && (
          <InboxQuickActionsPanel
            actions={quickActions}
            compact
            disabled={busy}
            onTrigger={handleQuickAction}
          />
        )}

        <div className="px-4 pt-2 pb-3.5">
          <div className="rounded-2xl border border-border bg-muted/60 transition-colors focus-within:border-accent focus-within:bg-surface">
            {attachments.length > 0 && (
              <div className="border-b border-border px-3 pt-2.5 pb-2">
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.path}
                      className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted px-2.5 py-1.5 text-xs text-primary"
                    >
                      {att.isImage ? (
                        <img
                          src={att.url}
                          alt={att.filename}
                          className="h-7 w-7 rounded-md object-cover"
                        />
                      ) : (
                        <FileText className="h-4 w-4 text-accent" />
                      )}
                      <span className="max-w-[140px] truncate font-medium">{att.filename}</span>
                      <button
                        type="button"
                        onClick={() => setAttachments((p) => p.filter((x) => x.path !== att.path))}
                        title="移除附件"
                        aria-label={`移除 ${att.filename}`}
                        className="rounded-full p-0.5 text-secondary hover:bg-surface hover:text-primary"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="px-4 pt-3 pb-1.5">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                disabled={busy}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 132)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (textareaRef.current) textareaRef.current.style.height = "auto";
                    void sendTurn(input, attachments);
                  }
                }}
                placeholder="附一句备注，粘贴发票链接 / 截图，或拖入票据…"
                className="max-h-[132px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-primary outline-none placeholder:text-secondary disabled:opacity-50"
              />
            </div>

            <input
              ref={fileRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              onChange={(e) => void handleUpload(e.target.files)}
              className="hidden"
            />

            <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
              <HStack align="center" gap={1}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                  title="上传发票 PDF / OFD 或图片收据"
                  aria-label="上传文件"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </HStack>

              <HStack align="center" gap={1.5}>
                {(busy || desktopStatus?.llmModel) && (
                  <div className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-secondary">
                    {busy && <StatusDot variant="accent" label="运行中" isPulsing />}
                    {desktopStatus?.llmModel && (
                      <span className="hidden max-w-[120px] truncate sm:inline">
                        {desktopStatus.llmModel}
                      </span>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy || (!input.trim() && attachments.length === 0)}
                  onClick={() => {
                    if (textareaRef.current) textareaRef.current.style.height = "auto";
                    void sendTurn(input, attachments);
                  }}
                  title="发送（Enter）"
                  aria-label="发送"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-bg text-on-accent transition-opacity hover:opacity-90 disabled:bg-muted disabled:text-disabled"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              </HStack>
            </div>
          </div>
        </div>
      </VStack>
    </Card>
  );
}
