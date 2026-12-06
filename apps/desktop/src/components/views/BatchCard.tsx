import { ArrowRight, Banknote, Check, Clock, FolderOpen, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { SessionSummary } from "../../types/agui";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${min}`;
}

function getBatchBadge(s: SessionSummary): { text: string; tone: string } {
  if (s.settledAt) {
    return { text: `已结清 · ${s.settledAt.slice(5)}`, tone: "bg-[#34c759]/18 text-[#1d7a36]" };
  }
  const total = s.invoiceCount ?? 0;
  const submitted = s.submittedCount ?? 0;
  if (total === 0) {
    return { text: "待导入票据", tone: "bg-black/[0.05] text-[#6e6e73]" };
  }
  if (submitted > 0 && submitted >= total) {
    return { text: "已全部报销", tone: "bg-[#34c759]/12 text-[#1d7a36]" };
  }
  if (submitted > 0) {
    return { text: `已报销 ${submitted}/${total}`, tone: "bg-[#0071e3]/10 text-[#0071e3]" };
  }
  return { text: "准备中", tone: "bg-[#ff9500]/12 text-[#b25000]" };
}

interface DeleteConfirmBoxProps {
  title: string;
  submittedCount: number;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function DeleteConfirmBox({
  title,
  submittedCount,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConfirmBoxProps) {
  return (
    <div className="mt-3 rounded-xl border border-[#ff3b30]/20 bg-[#fff5f5] p-3">
      <p className="text-[12px] font-medium text-[#b42318]">确定删除「{title}」？</p>
      <p className="mt-0.5 text-[11px] leading-relaxed text-[#7a271a]/80">
        {submittedCount > 0
          ? `未报销草稿将被清除；已报销的 ${submittedCount} 笔记录仍保留在共享台账中。`
          : "将同时移除本批次的对话记录与未报销草稿票据。"}
      </p>
      <div className="mt-2.5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={deleting}
          onClick={onCancel}
          className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.06]"
        >
          取消
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={onConfirm}
          className="rounded-full bg-[#ff3b30] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#e02e24] disabled:opacity-50"
        >
          {deleting ? "删除中…" : "确认删除"}
        </button>
      </div>
    </div>
  );
}

function SettleToggleButton({
  settled,
  onClick,
}: {
  settled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`apple-ease inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
        settled
          ? "bg-[#34c759]/15 text-[#1d7a36] hover:bg-black/[0.06] hover:text-[#6e6e73]"
          : "border border-[#1d7a36]/30 bg-white text-[#1d7a36] hover:bg-[#34c759]/12"
      }`}
    >
      <Banknote className="h-3 w-3" />
      {settled ? "撤销核销" : "确认到账"}
    </button>
  );
}

interface BatchCardProps {
  session: SessionSummary;
  isCurrent: boolean;
  onOpen: (threadId: string) => void;
  onRename: (threadId: string, title: string) => Promise<boolean>;
  onSettle: (threadId: string, settled: boolean) => Promise<boolean>;
  onDelete: (threadId: string) => Promise<boolean>;
}

export function BatchCard({
  session,
  isCurrent,
  onOpen,
  onRename,
  onSettle,
  onDelete,
}: BatchCardProps) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const badge = getBatchBadge(session);
  const totalCount = session.invoiceCount ?? 0;
  const confirmedCount = session.confirmedCount ?? 0;
  const submittedCount = session.submittedCount ?? 0;

  const commitRename = async () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== session.title) {
      await onRename(session.threadId, trimmed);
    }
    setEditing(false);
  };

  const commitDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(session.threadId);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div
      className={`apple-surface apple-ease group relative flex min-h-[168px] flex-col justify-between rounded-[20px] p-5 transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)] ${
        isCurrent ? "ring-1 ring-[#0071e3]/35" : ""
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0071e3]/[0.08] text-[#0071e3]">
            <FolderOpen className="h-4.5 w-4.5" />
          </span>
          <div className="flex items-center gap-1">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.tone}`}>
              {badge.text}
            </span>
            {!editing && !confirmDelete && (
              <>
                <button
                  type="button"
                  title="重命名批次"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraft(session.title);
                    setEditing(true);
                  }}
                  className="rounded-full p-1 text-[#86868b] opacity-0 transition-opacity hover:bg-black/[0.05] hover:text-[#1d1d1f] group-hover:opacity-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="删除批次"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDelete(true);
                  }}
                  className="rounded-full p-1 text-[#86868b] opacity-0 transition-opacity hover:bg-[#ff3b30]/10 hover:text-[#ff3b30] group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {confirmDelete ? (
          <DeleteConfirmBox
            title={session.title}
            submittedCount={submittedCount}
            deleting={deleting}
            onCancel={() => setConfirmDelete(false)}
            onConfirm={() => void commitDelete()}
          />
        ) : editing ? (
          <div className="mt-3 flex items-center gap-1.5">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitRename();
                if (e.key === "Escape") setEditing(false);
              }}
              className="w-full rounded-lg border border-[#0071e3]/40 bg-white px-2.5 py-1 text-[13.5px] font-semibold text-[#1d1d1f] outline-none"
            />
            <button
              type="button"
              onClick={() => void commitRename()}
              className="rounded-lg bg-[#0071e3] p-1.5 text-white hover:bg-[#0077ed]"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg bg-black/[0.06] p-1.5 text-[#6e6e73] hover:bg-black/[0.1]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpen(session.threadId)}
            className="mt-3 block w-full text-left"
          >
            <h3 className="line-clamp-1 text-[15px] font-semibold tracking-[-0.015em] text-[#1d1d1f] group-hover:text-[#0071e3]">
              {session.title}
            </h3>
            <p className="apple-num mt-1 flex items-center gap-1.5 text-[11.5px] text-[#86868b]">
              <Clock className="h-3 w-3" />
              <span>更新于 {formatShortDate(session.updatedAt)}</span>
            </p>
          </button>
        )}
      </div>

      {!confirmDelete && (
        <div className="mt-4 flex w-full items-center justify-between gap-2 border-t border-black/[0.05] pt-3">
          <button
            type="button"
            onClick={() => onOpen(session.threadId)}
            className="apple-num flex min-w-0 items-center gap-2.5 text-left text-[11.5px] text-[#6e6e73]"
          >
            <span>{totalCount} 张</span>
            {confirmedCount > 0 && <span className="text-[#0071e3]">可报 {confirmedCount}</span>}
            {submittedCount > 0 && <span className="text-[#1d7a36]">已报 {submittedCount}</span>}
          </button>
          <div className="flex shrink-0 items-center gap-2">
            {(submittedCount > 0 || session.settledAt) && (
              <SettleToggleButton
                settled={Boolean(session.settledAt)}
                onClick={() => void onSettle(session.threadId, !session.settledAt)}
              />
            )}
            <button
              type="button"
              onClick={() => onOpen(session.threadId)}
              className="flex items-center gap-1"
            >
              <span className="apple-num text-[14px] font-semibold text-[#1d1d1f]">
                ¥{session.totalAmountYuan ?? "0.00"}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#86868b] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0071e3]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
