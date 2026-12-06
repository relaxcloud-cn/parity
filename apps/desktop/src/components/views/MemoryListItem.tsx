import { Check, Pencil, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { labelForHabitKey } from "../../lib/ruleTemplates";
import type { MemoryEntry } from "../../types/agui";
import { AutoGrowTextarea } from "../sheets/AutoGrowTextarea";
import type { ProposedHabitChange } from "./HabitChangeProposalCard";

interface MemoryListItemProps {
  item: MemoryEntry;
  pendingUpdate?: ProposedHabitChange;
  pendingDelete: boolean;
  focused?: boolean;
  onEditPending?: (key: string, content: string) => void;
  onToggleFocus?: (key: string) => void;
  onSave: (key: string, content: string) => Promise<boolean>;
  onDelete: (key: string) => Promise<boolean>;
}

function CardActions({
  confirmDelete,
  focused,
  onToggleFocus,
  onStartEdit,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  confirmDelete: boolean;
  focused: boolean;
  onToggleFocus?: () => void;
  onStartEdit: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  if (confirmDelete) {
    return (
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onConfirmDelete}
          className="rounded-full bg-[#ff3b30] px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-[#d70015]"
        >
          确认删除
        </button>
        <button
          type="button"
          onClick={onCancelDelete}
          className="rounded-full px-2 py-0.5 text-[11px] text-[#6e6e73] hover:bg-black/[0.05]"
        >
          取消
        </button>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      {onToggleFocus && (
        <button
          type="button"
          onClick={onToggleFocus}
          title={focused ? "取消右侧助手引用" : "引用到右侧助手上下文"}
          className={`apple-ease inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
            focused
              ? "bg-[#0071e3] text-white"
              : "text-[#6e6e73] hover:bg-[#0071e3]/10 hover:text-[#0071e3]"
          }`}
        >
          <Sparkles className="h-3 w-3" />
          <span className="hidden sm:inline">{focused ? "已引用" : "引用"}</span>
        </button>
      )}
      <button
        type="button"
        onClick={onStartEdit}
        title="编辑内容"
        className="apple-ease rounded-full p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
      >
        <Pencil className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onRequestDelete}
        title="删除该条习惯"
        className="apple-ease rounded-full p-1.5 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}

function resolveCardClass(
  pendingDelete: boolean,
  hasPendingUpdate: boolean,
  editing: boolean,
  focused: boolean,
): string {
  if (pendingDelete) return "border-[#ff3b30]/40 bg-[#fff5f5]/85";
  if (hasPendingUpdate) return "border-[#0071e3]/40 bg-[#f4f8ff]/80";
  if (editing) return "border-[#0071e3]/50 bg-white shadow-[0_2px_10px_rgba(0,113,227,0.08)]";
  if (focused) {
    return "border-[#0071e3]/45 bg-[#f7faff]/70 ring-2 ring-[#0071e3]/15";
  }
  return "border-black/[0.06] bg-white hover:border-black/[0.12]";
}

export function MemoryListItem({
  item,
  pendingUpdate,
  pendingDelete,
  focused = false,
  onEditPending,
  onToggleFocus,
  onSave,
  onDelete,
}: MemoryListItemProps) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState(item.content);
  const [saving, setSaving] = useState(false);

  const label = labelForHabitKey(item.key);
  const cardCls = resolveCardClass(pendingDelete, Boolean(pendingUpdate), editing, focused);

  const startEdit = () => {
    if (pendingDelete || pendingUpdate) return;
    setConfirmDelete(false);
    setDraft(item.content);
    setEditing(true);
  };

  const handleSave = async () => {
    if (!draft.trim() || saving) return;
    setSaving(true);
    try {
      if (await onSave(item.key, draft.trim())) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`apple-ease group rounded-[16px] border px-4 py-3.5 transition ${cardCls}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-semibold text-[#1d1d1f]">
            {label}
          </span>
          <span className="apple-num text-[11px] text-[#86868b]">
            {item.updated_at.slice(0, 10)}
          </span>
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

        {!editing && (
          <CardActions
            confirmDelete={confirmDelete}
            focused={focused}
            {...(onToggleFocus ? { onToggleFocus: () => onToggleFocus(item.key) } : {})}
            onStartEdit={startEdit}
            onRequestDelete={() => setConfirmDelete(true)}
            onCancelDelete={() => setConfirmDelete(false)}
            onConfirmDelete={() => void onDelete(item.key)}
          />
        )}
      </div>

      {editing ? (
        <div className="mt-2.5 space-y-2">
          <textarea
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSave();
              } else if (e.key === "Escape") {
                setEditing(false);
              }
            }}
            className="w-full resize-y rounded-xl border border-[#0071e3]/45 bg-[#fbfbfd] px-3 py-2 text-[13px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-[#86868b]">⌘/Ctrl + Enter 保存 · Esc 取消</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-full px-3 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving || !draft.trim()}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-45"
              >
                <Check className="h-3 w-3" />
                保存
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={startEdit}
            title="点击直接编辑"
            className={`mt-2 block w-full cursor-text rounded-lg text-left text-[13px] leading-relaxed transition ${
              pendingDelete || pendingUpdate
                ? "text-[#86868b] line-through"
                : "text-[#1d1d1f] hover:text-[#0071e3]"
            }`}
          >
            {item.content}
          </button>
          {pendingUpdate && (
            <div className="mt-2 rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-[#0071e3]/25 focus-within:ring-2 focus-within:ring-[#0071e3]">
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
  );
}
