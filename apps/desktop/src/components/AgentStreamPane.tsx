import { Activity, ArrowUp, Check, Copy, Loader2, Plus, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import { CardRenderer } from "./CardRenderer";
import { MarkdownContent } from "./MarkdownContent";

const QUICK_PROMPTS = [
  "核验已导入的本地发票或海外收据，完成归类并生成贴票单",
  "同步近 30 日飞书邮箱发票并执行重复报销核验（可选）",
  "同步飞书历史报销审批到本地底库并提炼我的分类习惯（可选冷启动）",
];

const TOOL_LABELS: Record<string, string> = {
  mail_search: "检索企业邮箱",
  mail_read: "读取邮件与附件",
  dedup_check: "核验重复报销记录",
  ledger_query: "查询本地台账",
  ledger_upsert: "登记票据台账",
  approval_history_query: "检索历史审批底库",
  approval_history_sync: "同步历史审批底库",
  inspect_file: "解析票据明细",
  read_artifact: "读取完整票据长文本",
  fetch_url: "获取电子发票文件",
  render_print_packet: "生成报销贴票单",
  approval_submit: "组装报销审批单",
  memory_save: "保存归类规则",
  config_get: "读取报销档案配置",
  config_update: "保存报销档案配置",
  show_card: "生成核验确认项",
};

export function AgentStreamPane() {
  const {
    timeline,
    running,
    activeThreadId,
    sessions,
    sessionUsage,
    liveTurnTokens,
    setActiveNav,
    startPrompt,
    handleCardAction,
    selectInvoice,
    createNewSession,
    switchSession,
  } = useWorkbenchStore();
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const hasActiveStream = timeline.some((item) => item.kind === "assistant" && item.streaming);
  const lastTextLen = timeline.reduce(
    (sum, item) => sum + (item.kind === "assistant" || item.kind === "user" ? item.text.length : 0),
    0,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll smoothly as stream length grows
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [timeline.length, lastTextLen, running]);

  const submit = async () => {
    const text = input.trim();
    if (!text || running) return;
    setInput("");
    await startPrompt(text);
  };

  const copyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in insecure context
    }
  };

  return (
    <section className="no-print apple-surface flex h-full flex-col overflow-hidden rounded-[20px]">
      <div className="flex items-center justify-between border-b border-black/[0.05] px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            <Sparkles className="h-4 w-4 text-[#0071e3]" />
            智能核验助手
          </span>
          {sessions.length > 0 && (
            <select
              value={activeThreadId ?? ""}
              onChange={(e) => void switchSession(e.target.value)}
              className="rounded-full border border-black/[0.07] bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-medium text-[#424245] outline-none hover:border-black/[0.15]"
            >
              {sessions.map((s) => (
                <option key={s.threadId} value={s.threadId}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          {running && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#0071e3]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0071e3]" />
              实时核验中…
            </span>
          )}
          <button
            type="button"
            onClick={() => void createNewSession()}
            className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-[#f5f5f7] active:scale-[0.97]"
          >
            <Plus className="h-3 w-3" />
            新批次
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        {timeline.length === 0 && (
          <div className="apple-enter mx-auto mt-10 max-w-md text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071e3]/[0.08] text-[#0071e3]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              开始本周期票据核验
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6e6e73]">
              重复报销预警、费用归类与审批提交前核对均以交互卡片呈现，点选即可完成确认。
            </p>
            <div className="mt-6 flex flex-col gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void startPrompt(q)}
                  className="apple-ease rounded-2xl border border-black/[0.07] bg-[#f5f5f7]/75 px-4 py-3 text-left text-[12.5px] text-[#1d1d1f] hover:border-[#0071e3]/30 hover:bg-[#0071e3]/[0.05] active:scale-[0.99]"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {timeline.map((item) => {
          if (item.kind === "user") {
            return (
              <div key={item.id} className="apple-enter flex justify-end">
                <div className="max-w-[82%] rounded-[20px] rounded-br-[6px] bg-[#0071e3] px-4 py-2.5 text-[13px] leading-relaxed text-white shadow-[0_1px_2px_rgba(0,113,227,0.22)]">
                  {item.text}
                </div>
              </div>
            );
          }
          if (item.kind === "tool") {
            const label = TOOL_LABELS[item.toolName] ?? "执行票据处理";
            return (
              <div
                key={item.id}
                className="apple-enter mr-1.5 inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-[#f5f5f7] px-3 py-1 text-[11px] font-medium text-[#424245]"
              >
                {item.done ? (
                  <Check className="h-3 w-3 text-[#34c759]" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                )}
                <span>{label}</span>
              </div>
            );
          }
          if (item.kind === "assistant") {
            return (
              <article key={item.id} className="apple-enter group space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#86868b]">
                    <Sparkles className="h-3 w-3 text-[#0071e3]" />
                    智能核验助手
                  </span>
                  {!item.streaming && item.text.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void copyReply(item.id, item.text)}
                      className="apple-ease inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-[#86868b] opacity-0 hover:bg-black/[0.04] hover:text-[#1d1d1f] group-hover:opacity-100"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3 w-3 text-[#34c759]" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="pl-0.5">
                  <MarkdownContent content={item.text} streaming={item.streaming} />
                </div>
              </article>
            );
          }
          return (
            <div key={item.id} className="apple-enter">
              <CardRenderer
                card={item.card}
                state={item.state}
                resolutionLabel={item.resolutionLabel}
                onAction={(a, l) => void handleCardAction(a, l)}
                onInspectInvoice={selectInvoice}
              />
            </div>
          );
        })}

        {running && !hasActiveStream && (
          <div className="apple-enter inline-flex items-center gap-2 rounded-full bg-[#f5f5f7] px-3.5 py-2 text-[12px] text-[#6e6e73]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
            <span>正在分析票据与核验规则…</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="border-t border-black/[0.05] bg-white/90 px-4 py-2.5">
        <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-[#86868b]">
          <span className="inline-flex items-center gap-1.5">
            {running ? (
              <>
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0071e3]" />
                <span className="text-[#0071e3]">实时运行中</span>
              </>
            ) : (
              <span>核验就绪</span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setActiveNav("usage")}
            title={`输入 ${sessionUsage.prompt_tokens.toLocaleString()} · 输出 ${sessionUsage.completion_tokens.toLocaleString()} · 合计 ${sessionUsage.total_tokens.toLocaleString()} tokens`}
            className="apple-ease apple-num inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 hover:bg-black/[0.04] hover:text-[#1d1d1f]"
          >
            <Activity className="h-3 w-3 text-[#86868b]" />
            {running && liveTurnTokens > 0 ? (
              <span>本次 ~{liveTurnTokens.toLocaleString()} tokens</span>
            ) : (
              <span>
                本批次{" "}
                {sessionUsage.total_tokens >= 1000
                  ? `${(sessionUsage.total_tokens / 1000).toFixed(1)}k`
                  : sessionUsage.total_tokens}{" "}
                tokens
              </span>
            )}
          </button>
        </div>
        <div className="apple-ease flex items-center gap-2 rounded-full border border-black/[0.09] bg-[#f5f5f7]/80 py-1.5 pr-1.5 pl-4 focus-within:border-[#0071e3]/50 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(0,113,227,0.12)]">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            placeholder="输入核验指令，例如：核验本月企业邮箱发票并归类…"
            className="flex-1 bg-transparent text-[12.5px] text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
          />
          <button
            type="button"
            disabled={running || input.trim().length === 0}
            onClick={() => void submit()}
            className="apple-ease flex h-8 w-8 items-center justify-center rounded-full bg-[#0071e3] text-white hover:bg-[#0077ed] active:scale-[0.94] disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
