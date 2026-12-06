import { BookMarked, Check, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { ALL_RULE_LABELS, RULE_CATEGORIES, type RuleTemplate } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

function RuleTemplateRow({
  item,
  savedContent,
  onSave,
  onDelete,
}: {
  item: RuleTemplate;
  savedContent?: string;
  onSave: (key: string, content: string) => Promise<boolean>;
  onDelete: (key: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(savedContent ?? "");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const dirty = draft.trim() !== (savedContent ?? "").trim();

  const handleSave = async () => {
    if (!draft.trim()) return;
    setSaving(true);
    try {
      const ok = await onSave(item.key, draft.trim());
      if (ok) {
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 1500);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-black/[0.06] bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-[12.5px] font-semibold text-[#1d1d1f]">{item.label}</span>
          <span className="ml-2 text-[11px] text-[#86868b]">{item.hint}</span>
        </div>
        {savedContent && (
          <button
            type="button"
            onClick={() => {
              setDraft("");
              void onDelete(item.key);
            }}
            title="清空此规则"
            className="apple-ease rounded-full p-1 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleSave();
          }}
          placeholder={item.placeholder}
          className="flex-1 rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
        />
        <button
          type="button"
          disabled={saving || !draft.trim() || (!dirty && Boolean(savedContent))}
          onClick={() => void handleSave()}
          className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:bg-black/[0.07] disabled:text-[#86868b]"
        >
          {savedFlash ? <Check className="h-3.5 w-3.5" /> : null}
          {savedFlash ? "已生效" : savedContent ? "更新" : "保存"}
        </button>
      </div>
    </div>
  );
}

export function MemoryView() {
  const { memories, openProfileCard, saveMemoryRule, deleteMemoryRule } = useWorkbenchStore();
  const [customKey, setCustomKey] = useState("");
  const [customContent, setCustomContent] = useState("");
  const [savingCustom, setSavingCustom] = useState(false);

  const memoryMap = new Map(memories.map((m) => [m.key, m]));
  const customMemories = memories.filter((m) => !(m.key in ALL_RULE_LABELS));

  const handleAddCustom = async () => {
    if (!customKey.trim() || !customContent.trim()) return;
    setSavingCustom(true);
    try {
      const ok = await saveMemoryRule(customKey.trim(), customContent.trim());
      if (ok) {
        setCustomKey("");
        setCustomContent("");
      }
    } finally {
      setSavingCustom(false);
    }
  };

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="apple-surface flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            个人归类与报销规则（实时热生效）
          </h2>
          <p className="mt-0.5 text-[12px] text-[#86868b]">
            配置地点锚点、加班打车时段与项目映射后，智能体每轮核验自动套用，精准识别加班打车、差旅与疑似私人行程。
          </p>
        </div>
        <button
          type="button"
          onClick={openProfileCard}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
          调整个人与开票抬头
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto pr-1 pb-6">
        {RULE_CATEGORIES.map((cat) => (
          <section key={cat.id} className="apple-surface rounded-[20px] p-4">
            <div className="mb-3">
              <h3 className="text-[13px] font-semibold text-[#1d1d1f]">{cat.title}</h3>
              <p className="mt-0.5 text-[11.5px] text-[#86868b]">{cat.subtitle}</p>
            </div>
            <div className="space-y-2.5">
              {cat.items.map((item) => {
                const existing = memoryMap.get(item.key)?.content;
                return (
                  <RuleTemplateRow
                    key={`${item.key}:${existing ?? ""}`}
                    item={item}
                    {...(existing ? { savedContent: existing } : {})}
                    onSave={saveMemoryRule}
                    onDelete={deleteMemoryRule}
                  />
                );
              })}
            </div>
          </section>
        ))}

        <section className="apple-surface rounded-[20px] p-4">
          <h3 className="text-[13px] font-semibold text-[#1d1d1f]">其他自定义规则</h3>
          <p className="mt-0.5 text-[11.5px] text-[#86868b]">
            补充任意个人偏好或公司特殊财务要求（如特定商户归类、住宿标准等）。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={customKey}
              onChange={(e) => setCustomKey(e.target.value)}
              placeholder="规则名称（如：住宿标准）"
              className="w-44 rounded-xl border border-black/[0.09] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
            />
            <input
              value={customContent}
              onChange={(e) => setCustomContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleAddCustom();
              }}
              placeholder="输入具体规则说明…"
              className="min-w-[220px] flex-1 rounded-xl border border-black/[0.09] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
            />
            <button
              type="button"
              disabled={savingCustom || !customKey.trim() || !customContent.trim()}
              onClick={() => void handleAddCustom()}
              className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              添加规则
            </button>
          </div>

          {customMemories.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {customMemories.map((item) => (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-2 rounded-2xl border border-black/[0.06] bg-white p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1d1d1f]">
                      <BookMarked className="h-3.5 w-3.5 text-[#5856d6]" />
                      <span className="truncate">{item.key}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-[#424245]">{item.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteMemoryRule(item.key)}
                    title="删除此规则"
                    className="rounded-full p-1 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
