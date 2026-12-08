import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Loader2, Paperclip, Send, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { streamInboxChat } from "../../lib/inboxApi";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../../lib/uploadApi";
import type { AgUiEvent, InvoiceRow, UploadedAttachment } from "../../types/agui";
import { MarkdownContent } from "../MarkdownContent";

const TOOL_LABELS: Record<string, string> = {
  inspect_file: "解析票据原件",
  fetch_url: "下载电子发票",
  ledger_query: "查看待报销票夹",
  ledger_upsert: "整理并存入票夹",
  dedup_check: "防重核验",
  fx_convert: "汇率折算",
  web_search: "核验商户信息",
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
  onInboxUpdated: (invoices: InvoiceRow[]) => void;
  incomingUploads: UploadedAttachment[];
  onClearIncoming: () => void;
}

const QUICK_PROMPTS = [
  "检查票夹里有哪些缺行程单、缺付款截图或疑似重复",
  "把刚上传的付款截图挂到对应的订阅票据上",
  "按月份汇总票夹里的待报销总额",
];

export function InboxAgentChat({ onInboxUpdated, incomingUploads, onClearIncoming }: Props) {
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "把发票 PDF/OFD、付款截图或发票链接直接拖进页面或 `Ctrl+V` 粘贴即可。我会自动解析入夹、配对行程单与付款截图并检查历史重复。",
    },
  ]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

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
    const uploaded = await uploadLocalFiles(files);
    if (uploaded.length > 0) setAttachments((prev) => [...prev, ...uploaded]);
    if (fileRef.current) fileRef.current.value = "";
  };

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
          <Text type="supporting" color="secondary">
            随手丢票 · 自动归类配对
          </Text>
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
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-border/60 bg-muted/30 px-3 py-2">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => void sendTurn(q, attachments)}
              className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-secondary transition-colors hover:border-accent/50 hover:text-primary disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <div className="border-t border-border p-3">
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.path}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] text-primary"
                >
                  {att.filename}
                  <button
                    type="button"
                    onClick={() => setAttachments((p) => p.filter((x) => x.path !== att.path))}
                    className="cursor-pointer text-secondary hover:text-primary"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              onChange={(e) => void handleUpload(e.target.files)}
              className="hidden"
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<Paperclip size={14} />}
              label="附文件"
              isDisabled={busy}
              onClick={() => fileRef.current?.click()}
            />
            <textarea
              rows={2}
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendTurn(input, attachments);
                }
              }}
              placeholder="附一句备注或直接粘贴发票链接 / 截图（Enter 发送）…"
              className="flex-1 resize-none rounded-lg border border-border bg-card px-3 py-1.5 text-[12.5px] text-primary outline-none focus:border-accent"
            />
            <Button
              size="sm"
              variant="primary"
              icon={<Send size={14} />}
              label="发送"
              isDisabled={busy || (!input.trim() && attachments.length === 0)}
              onClick={() => void sendTurn(input, attachments)}
            />
          </div>
        </div>
      </VStack>
    </Card>
  );
}
