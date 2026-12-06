import { AtSign, Check, Eye, FileSpreadsheet, Save, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";

const CATEGORY_SEGMENTS: { key: Exclude<InvoiceCategory, "needs_review">; label: string }[] = [
  { key: "daily", label: "日常" },
  { key: "travel", label: "差旅" },
  { key: "entertainment", label: "招待" },
];

const STATUS_SEGMENTS: { key: InvoiceStatus; label: string; activeText: string }[] = [
  { key: "confirmed", label: "可报销", activeText: "text-[#1d7a36]" },
  { key: "pending", label: "待核验", activeText: "text-[#1d1d1f]" },
  { key: "skipped_duplicate", label: "排除", activeText: "text-[#b25000]" },
];

const ROLE_SEGMENTS: { key: InvoiceRole; label: string }[] = [
  { key: "normal", label: "正常" },
  { key: "substitute", label: "替票" },
  { key: "uninvoiced_expense", label: "无票" },
];

export function InvoiceInspectorPanel({ current }: { current: InvoiceRow | undefined }) {
  const {
    updateInvoice,
    openInvoiceSheet,
    openOriginalPreview,
    requestMentionInvoice,
    startPrompt,
    running,
  } = useWorkbenchStore(
    useShallow((s) => ({
      updateInvoice: s.updateInvoice,
      openInvoiceSheet: s.openInvoiceSheet,
      openOriginalPreview: s.openOriginalPreview,
      requestMentionInvoice: s.requestMentionInvoice,
      startPrompt: s.startPrompt,
      running: s.running,
    })),
  );
  const [projectName, setProjectName] = useState("");
  const [description, setDescription] = useState("");
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setProjectName(current?.projectName ?? "");
    setDescription(current?.description ?? "");
    setSavedFlash(false);
  }, [current?.projectName, current?.description]);

  if (!current) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-black/[0.08] p-6 text-center text-[12px] text-[#86868b]">
        点击左侧票据清单中的任意发票，即可在此查看原件、归类与编辑。
      </div>
    );
  }

  const dirty =
    projectName.trim() !== (current.projectName ?? "") ||
    description.trim() !== current.description;

  const flashSaved = () => {
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1600);
  };

  const patchInvoice = async (patch: Parameters<typeof updateInvoice>[0]) => {
    const ok = await updateInvoice(patch);
    if (ok) flashSaved();
  };

  const handleSaveText = () =>
    patchInvoice({
      id: current.id,
      projectName: projectName.trim(),
      description: description.trim(),
    });

  const handleAskAgent = () => {
    if (running) return;
    void startPrompt(
      `请核验这张发票（销方：${current.vendor}，日期：${current.serviceDate}，金额：¥${current.amountYuan}，号码：${current.invoiceNumber ?? "无"}，说明：${current.description}），确认是否重复、应归入哪类报销以及是否缺配套单据。`,
    );
  };

  const isSubmitted = current.status === "submitted";

  return (
    <div className="apple-enter space-y-4 text-[12px]">
      <div className="space-y-2.5 border-b border-black/[0.06] pb-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div title={current.vendor} className="truncate text-[13px] font-medium text-[#424245]">
              {current.vendor}
            </div>
            <div className="apple-num mt-0.5 flex items-baseline gap-2">
              <span className="text-[24px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">
                ¥{current.amountYuan}
              </span>
              {savedFlash && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#1d7a36]">
                  <Check className="h-3 w-3" />
                  已保存
                </span>
              )}
            </div>
            {current.role === "substitute" && current.ticketFaceYuan && (
              <div className="mt-0.5 text-[11px] text-[#5856d6]">
                替票票面 ¥{current.ticketFaceYuan}
                {current.actualPaidYuan ? ` · 原实付 ¥${current.actualPaidYuan}` : ""}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => openOriginalPreview(current.id)}
            className="apple-ease inline-flex shrink-0 items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:border-[#0071e3]/35 hover:bg-[#0071e3]/[0.07] hover:text-[#0071e3] active:scale-[0.97]"
          >
            <Eye className="h-3.5 w-3.5" />
            原件
          </button>
        </div>

        <div className="apple-num flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#86868b]">
          <span>{current.serviceDate}</span>
          {current.invoiceNumber && (
            <span title={current.invoiceNumber} className="font-mono text-[#6e6e73]">
              #{current.invoiceNumber}
            </span>
          )}
          {current.hasItinerary && (
            <span className="rounded-full bg-[#34c759]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#1d7a36]">
              含行程单
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3.5">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6e6e73]">报销分类</span>
            {current.category === "needs_review" && (
              <span className="text-[10.5px] font-medium text-[#b25000]">待归类</span>
            )}
          </div>
          <div className="grid grid-cols-3 rounded-[10px] bg-black/[0.05] p-0.5">
            {CATEGORY_SEGMENTS.map((opt) => {
              const active = current.category === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void patchInvoice({ id: current.id, category: opt.key })}
                  className={`apple-ease rounded-[8px] py-1.5 text-[11.5px] font-medium ${
                    active
                      ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[#6e6e73] hover:text-[#1d1d1f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6e6e73]">核验状态</span>
            {isSubmitted && (
              <button
                type="button"
                onClick={() => void patchInvoice({ id: current.id, status: "confirmed" })}
                className="text-[10.5px] font-medium text-[#5856d6] hover:underline"
              >
                已提交 · 改回可报销
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 rounded-[10px] bg-black/[0.05] p-0.5">
            {STATUS_SEGMENTS.map((opt) => {
              const active = current.status === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void patchInvoice({ id: current.id, status: opt.key })}
                  className={`apple-ease rounded-[8px] py-1.5 text-[11.5px] font-medium ${
                    active
                      ? `bg-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] ${opt.activeText}`
                      : "text-[#6e6e73] hover:text-[#1d1d1f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">归属项目</span>
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            onBlur={() => {
              if (dirty) void handleSaveText();
            }}
            placeholder="如：通用出差 / XX项目"
            className="w-full rounded-[10px] border border-transparent bg-[#f5f5f7] px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none placeholder:text-[#a1a1a6] focus:border-[#0071e3]/45 focus:bg-white"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">用途与摘要</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (dirty) void handleSaveText();
            }}
            className="w-full resize-none rounded-[10px] border border-transparent bg-[#f5f5f7] px-3 py-2 text-[12px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3]/45 focus:bg-white"
          />
        </label>

        {dirty && (
          <button
            type="button"
            onClick={() => void handleSaveText()}
            className="apple-ease inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0071e3] py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
          >
            <Save className="h-3.5 w-3.5" />
            保存修改
          </button>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] pt-3">
          <span className="text-[11px] font-medium text-[#86868b]">票据类型</span>
          <div className="inline-flex rounded-[8px] bg-black/[0.05] p-0.5">
            {ROLE_SEGMENTS.map((opt) => {
              const active = (current.role ?? "normal") === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void patchInvoice({ id: current.id, role: opt.key })}
                  className={`apple-ease rounded-[6px] px-2.5 py-0.5 text-[11px] font-medium ${
                    active
                      ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[#6e6e73] hover:text-[#1d1d1f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 border-t border-black/[0.06] pt-3">
        <button
          type="button"
          onClick={() => requestMentionInvoice(current)}
          className="apple-ease inline-flex items-center justify-center gap-1 rounded-xl bg-[#f5f5f7] py-2 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-black/[0.07] active:scale-[0.98]"
        >
          <AtSign className="h-3.5 w-3.5 text-[#0071e3]" />
          提及修改
        </button>
        <button
          type="button"
          onClick={() => openInvoiceSheet(current.category)}
          className="apple-ease inline-flex items-center justify-center gap-1 rounded-xl bg-[#f5f5f7] py-2 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-black/[0.07] active:scale-[0.98]"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#1d7a36]" />
          贴票单
        </button>
        <button
          type="button"
          disabled={running}
          onClick={handleAskAgent}
          className="apple-ease inline-flex items-center justify-center gap-1 rounded-xl bg-[#f5f5f7] py-2 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/10 active:scale-[0.98] disabled:opacity-40"
        >
          <Sparkles className="h-3.5 w-3.5" />
          助手核验
        </button>
      </div>
    </div>
  );
}
