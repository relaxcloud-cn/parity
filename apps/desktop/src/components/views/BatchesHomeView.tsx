import { CheckCircle2, FileCheck2, Plus } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { BatchCard } from "./BatchCard";
import { OnboardingChecklistCard } from "./OnboardingChecklistCard";

export function BatchesHomeView() {
  const {
    sessions,
    activeThreadId,
    reimbursedLedger,
    openBatch,
    createNewSession,
    renameSession,
    settleSession,
    deleteSession,
    setActiveNav,
  } = useWorkbenchStore();
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async () => {
    setSubmitting(true);
    try {
      await createNewSession(newTitle.trim() || undefined);
      setNewTitle("");
      setCreating(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="apple-enter mx-auto flex h-full max-w-6xl flex-col gap-5 overflow-y-auto px-2 py-2 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">
            我的报销批次
          </h1>
          <p className="mt-1 text-[12.5px] text-[#6e6e73]">
            每个报销批次独立归集票据、核验对话与贴票单；已报销记录在全局台账中共享防重。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveNav("approvals")}
          className="apple-ease inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-white px-3.5 py-2 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
        >
          <FileCheck2 className="h-3.5 w-3.5 text-[#1d7a36]" />
          <span>已报销共享台账</span>
          <span className="apple-num rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[11px] font-semibold text-[#1d7a36]">
            {reimbursedLedger.length}
          </span>
        </button>
      </div>

      <OnboardingChecklistCard />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="apple-ease flex min-h-[168px] flex-col justify-between rounded-[20px] border border-dashed border-[#0071e3]/35 bg-[#f5f9ff]/75 p-5">
          {!creating ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex h-full flex-col items-center justify-center gap-2.5 text-center"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0071e3] text-white shadow-[0_4px_12px_rgba(0,113,227,0.28)]">
                <Plus className="h-5 w-5" />
              </span>
              <div>
                <div className="text-[14.5px] font-semibold text-[#1d1d1f]">新建报销批次</div>
                <div className="mt-0.5 text-[11.5px] text-[#6e6e73]">
                  如「2026年12月出差报销」「日常报销」
                </div>
              </div>
            </button>
          ) : (
            <div className="flex h-full flex-col justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-semibold text-[#1d1d1f]">新建报销批次</div>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleCreate();
                    if (e.key === "Escape") setCreating(false);
                  }}
                  placeholder="输入批次名称（留空自动按年月命名）"
                  className="mt-2.5 w-full rounded-xl border border-[#0071e3]/35 bg-white px-3 py-2 text-[12.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setNewTitle("");
                  }}
                  className="rounded-full px-3 py-1.5 text-[12px] font-medium text-[#6e6e73] hover:bg-black/[0.05]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreate()}
                  className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  创建并进入
                </button>
              </div>
            </div>
          )}
        </div>

        {sessions.map((s) => (
          <BatchCard
            key={s.threadId}
            session={s}
            isCurrent={s.threadId === activeThreadId}
            onOpen={(id) => void openBatch(id)}
            onRename={renameSession}
            onSettle={settleSession}
            onDelete={deleteSession}
          />
        ))}
      </div>
    </div>
  );
}
