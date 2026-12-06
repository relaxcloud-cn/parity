import { ArrowUp, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MemoryEntry } from "../../types/agui";

export interface HabitSuggestionItem {
  key: string;
  label: string;
  suggestedContent: string;
  evidence: string;
  sourceCount: number;
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface HabitCoachChatProps {
  hasLlm: boolean;
  memoriesCount: number;
  suggestionsCount: number;
  justOnboarded: boolean;
  onSyncMemories: (memories: MemoryEntry[]) => void;
  onSyncSuggestions: (suggestions: HabitSuggestionItem[]) => void;
  onTriggerDiscover: () => void;
}

function buildInitialGreeting(
  hasLlm: boolean,
  memoriesCount: number,
  suggestionsCount: number,
  justOnboarded: boolean,
): string {
  if (!hasLlm) {
    return "先去左侧「系统设置」接好大模型引擎后，我就可以在这里通过对话帮你快速建立和调整报销习惯。";
  }
  if (memoriesCount === 0) {
    const prefix = justOnboarded ? "大模型已经接好啦 🎉 " : "欢迎来到报销习惯！";
    const sugHint =
      suggestionsCount > 0
        ? "\n\n左侧我已经从历史票据里先猜了几条，你也可以直接在这里告诉我怎么改。"
        : "";
    return `${prefix}为了以后审票更懂你、不用每次反复确认，花 30 秒告诉我这 3 件事就行（随便说一两句也行）：\n\n1. 常驻哪个城市？公司和住处大概在哪个片区或地铁站附近？\n2. 最近常去哪出差，一般对应什么客户或项目？\n3. 加班打车（比如晚上几点后）或餐饮招待，平时怎么报销？${sugHint}`;
  }
  return "这里是专属「习惯调教对话」（不影响工作台审票会话）。你可以直接让我新增、合并、修改或删除左侧的任意一条习惯，比如纠正办公地/住处、补充项目编号，改完立即热生效。";
}

export function HabitCoachChat({
  hasLlm,
  memoriesCount,
  suggestionsCount,
  justOnboarded,
  onSyncMemories,
  onSyncSuggestions,
  onTriggerDiscover,
}: HabitCoachChatProps) {
  const [messages, setMessages] = useState<ChatMsg[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      content: buildInitialGreeting(hasLlm, memoriesCount, suggestionsCount, justOnboarded),
    },
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0]?.id === "welcome") {
        return [
          {
            id: "welcome",
            role: "assistant",
            content: buildInitialGreeting(hasLlm, memoriesCount, suggestionsCount, justOnboarded),
          },
        ];
      }
      return prev;
    });
  }, [hasLlm, memoriesCount, suggestionsCount, justOnboarded]);

  const scrollKey = `${messages.length}:${sending ? "1" : "0"}`;
  useEffect(() => {
    if (scrollKey) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [scrollKey]);

  const sendText = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;

    if (text === "先按我已有的历史票据帮我提炼") {
      onTriggerDiscover();
    }

    const userMsg: ChatMsg = { id: `u_${Date.now()}`, role: "user", content: text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setDraft("");
    setSending(true);

    try {
      const payloadMessages = nextHistory
        .filter((m) => m.id !== "welcome" || m.role === "assistant")
        .map((m) => ({ role: m.role, content: m.content }));
      const resp = await fetch("/api/memories/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: payloadMessages }),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        reply?: string;
        memories?: MemoryEntry[];
        suggestions?: HabitSuggestionItem[];
      };
      if (Array.isArray(data.memories)) onSyncMemories(data.memories);
      if (Array.isArray(data.suggestions)) onSyncSuggestions(data.suggestions);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: data.reply?.trim() || "已经帮你更新好了。",
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          content: "刚刚连接后台失败，请确认本地服务已运行后重试。",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleReset = () => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content: buildInitialGreeting(hasLlm, memoriesCount, suggestionsCount, false),
      },
    ]);
  };

  const quickPrompts =
    memoriesCount === 0
      ? [
          "我是第一次用，你一个一个问我吧",
          "我常驻北京，先记一下办公地和住处",
          "先按我已有的历史票据帮我提炼",
        ]
      : [
          "帮我看看左边待确认的建议，一起整理掉",
          "补充一个出差城市对应的客户/项目名",
          "调整一下我的加班打车时间口径",
        ];

  return (
    <aside className="apple-surface flex h-full min-h-[480px] flex-col overflow-hidden rounded-[22px] border border-black/[0.06]">
      <div className="flex items-center justify-between border-b border-black/[0.05] bg-[#fbfbfd] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0071e3]/10 text-[#0071e3]">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-[#1d1d1f]">习惯调教助理</div>
            <div className="text-[10.5px] text-[#86868b]">独立对话 · 实时同步左侧习惯</div>
          </div>
        </div>
        {messages.length > 1 && (
          <button
            type="button"
            onClick={handleReset}
            title="重新开始对话"
            className="rounded-full p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[12.5px] leading-relaxed ${
                m.role === "user"
                  ? "rounded-br-md bg-[#0071e3] text-white"
                  : "rounded-bl-md bg-[#f5f5f7] text-[#1d1d1f]"
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-[#f5f5f7] px-3.5 py-2 text-[12px] text-[#6e6e73]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
              正在理解并同步你的报销习惯…
            </div>
          </div>
        )}

        {messages.length === 1 && hasLlm && !sending && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void sendText(p)}
                className="apple-ease rounded-full border border-[#0071e3]/20 bg-[#f4f8ff] px-3 py-1 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3] hover:text-white"
              >
                {p}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-black/[0.05] bg-white p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-black/[0.09] bg-[#f9f9fb] px-3 py-2 focus-within:border-[#0071e3]/50 focus-within:bg-white">
          <textarea
            rows={2}
            value={draft}
            disabled={!hasLlm || sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendText(draft);
              }
            }}
            placeholder={
              hasLlm
                ? "直接说你想怎么改，例如：丰体时代是我住处，雄安那条项目叫中化数字化…"
                : "请先在「系统设置」接好模型…"
            }
            className="max-h-28 flex-1 resize-none bg-transparent text-[12.5px] leading-relaxed text-[#1d1d1f] outline-none placeholder:text-[#86868b] disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!hasLlm || sending || !draft.trim()}
            onClick={() => void sendText(draft)}
            className="apple-ease flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-white hover:bg-[#0077ed] active:scale-[0.96] disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
