import { Trash2 } from "lucide-react";
import { useState } from "react";
import { labelForHabitKey } from "../../lib/ruleTemplates";
import type { MemoryEntry } from "../../types/agui";
import { AutoGrowTextarea } from "../sheets/AutoGrowTextarea";
import type { ProposedHabitChange } from "./HabitChangeProposalCard";

interface MemoryListItemProps {
  item: MemoryEntry;
  pendingUpdate?: ProposedHabitChange;
  pendingDelete: boolean;
  onEditPending?: (key: string, content: string) => void;
  onSave: (key: string, content: string) => Promise<boolean>;
  onDelete: (key: string) => Promise<boolean>;
}

export function MemoryListItem({
  item,
  pendingUpdate,
  pendingDelete,
  onEditPending,
  onSave,
  onDelete,
}: MemoryListItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.content);

  const rowCls = pendingDelete
    ? "border-l-2 border-[#ff3b30] bg-[#fff5f5]/80"
    : pendingUpdate
      ? "border-l-2 border-[#0071e3] bg-[#f4f8ff]/75"
      : "";

  const handleSave = async () => {
    if (!draft.trim()) return;
    if (await onSave(item.key, draft.trim())) setEditing(false);
  };

  return (
    <div className={`group px-5 py-4 transition ${rowCls}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#86868b]">
            <span className="font-medium text-[#424245]">{labelForHabitKey(item.key)}</span>
            <span>·</span>
            <span className="apple-num">{item.updated_at.slice(0, 10)}</span>
            {pendingDelete && (
              <span className="rounded-full bg-[#ff3b30]/12 px-2 py-0.5 text-[10px] font-medium text-[#d70015]">
                待确认删除
              </span>
            )}
            {pendingUpdate && (
              <span className="rounded-full bg-[#0071e3]/12 px-2 py-0.5 text-[10px] font-medium text-[#0071e3]">
                待确认修改
              </span>
            )}
          </div>

          {editing ? (
            <div className="mt-2 space-y-2">
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full resize-y rounded-xl border border-[#0071e3]/60 bg-white px-3 py-2 text-[13px] leading-relaxed text-[#1d1d1f] outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="rounded-full bg-[#0071e3] px-3.5 py-1 text-[11.5px] font-medium text-white"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-full px-3 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05]"
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <>
              <p
                className={`mt-1 text-[13px] leading-relaxed ${
                  pendingDelete || pendingUpdate ? "text-[#86868b] line-through" : "text-[#1d1d1f]"
                }`}
              >
                {item.content}
              </p>
              {pendingUpdate && (
                <div className="mt-1.5 rounded-lg bg-white px-2 py-1 ring-1 ring-[#0071e3]/25 focus-within:ring-2 focus-within:ring-[#0071e3]">
                  <AutoGrowTextarea
                    value={pendingUpdate.content ?? ""}
                    onChange={(val) => onEditPending?.(item.key, val)}
                    placeholder="可直接编辑待确认的新习惯内容…"
                    className="text-[13px] leading-relaxed text-[#1d1d1f]"
                  />
                </div>
              )}
            </>
          )}
        </div>

        {!editing && (
          <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
            <button
              type="button"
              onClick={() => {
                setDraft(item.content);
                setEditing(true);
              }}
              className="rounded-full px-2.5 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
            >
              修改
            </button>
            <button
              type="button"
              onClick={() => void onDelete(item.key)}
              title="忘掉这条习惯"
              className="rounded-full p-1.5 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
