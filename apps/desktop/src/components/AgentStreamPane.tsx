import { Send, Sparkles, Wrench } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import { CardRenderer } from "./CardRenderer";

const QUICK_PROMPTS = [
  "帮我找 11 月的发票并查重整理",
  "去收件箱捞一下漏掉的滴滴行程单",
  "只生成贴票单和 A4 打印包",
];

export function AgentStreamPane() {
  const { timeline, running, startPrompt, handleCardAction, selectInvoice } = useWorkbenchStore();
  const [input, setInput] = useState("");

  const submit = async () => {
    const text = input.trim();
    if (!text) return;
    setInput("");
    await startPrompt(text);
  };

  return (
    <section className="no-print flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          AG-UI 智能协同流
        </span>
        {running && <span className="text-xs text-indigo-600">运行中...</span>}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {timeline.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
            <p className="font-medium text-slate-700">直接告诉我你要整理哪段时间的发票：</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void startPrompt(q)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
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
              <div key={item.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-xl bg-slate-900 px-3 py-2 text-xs text-white">
                  {item.text}
                </div>
              </div>
            );
          }
          if (item.kind === "tool") {
            return (
              <div
                key={item.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600 mr-1.5"
              >
                <Wrench className="h-3 w-3" />
                <span>{item.toolName}</span>
                <span>{item.done ? "✓" : "…"}</span>
              </div>
            );
          }
          if (item.kind === "assistant") {
            return (
              <div
                key={item.id}
                className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700"
              >
                {item.text}
              </div>
            );
          }
          return (
            <CardRenderer
              key={item.id}
              card={item.card}
              state={item.state}
              resolutionLabel={item.resolutionLabel}
              onAction={(a, l) => void handleCardAction(a, l)}
              onInspectInvoice={selectInvoice}
            />
          );
        })}
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-indigo-400 focus-within:bg-white">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            placeholder="例如：帮我找 11 月的发票并查重整理..."
            className="flex-1 bg-transparent text-xs outline-none"
          />
          <button
            type="button"
            onClick={() => void submit()}
            className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-700"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
