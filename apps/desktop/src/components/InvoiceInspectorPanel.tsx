import { Check, Eye, FileSpreadsheet, Save, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";

const ROLE_OPTIONS: { key: InvoiceRole; label: string }[] = [
  { key: "normal", label: "正常报销票" },
  { key: "substitute", label: "替票" },
  { key: "uninvoiced_expense", label: "无票支出" },
];

const CATEGORY_OPTIONS: { key: InvoiceCategory; label: string }[] = [
  { key: "daily", label: "日常费用" },
  { key: "travel", label: "差旅费用" },
  { key: "entertainment", label: "业务招待" },
  { key: "needs_review", label: "待归类" },
];

const STATUS_OPTIONS: { key: InvoiceStatus; label: string; activeCls: string }[] = [
  {
    key: "confirmed",
    label: "可报销",
    activeCls: "bg-[#34c759]/15 text-[#1d7a36] border-[#34c759]/40",
  },
  {
    key: "submitted",
    label: "已提交",
    activeCls: "bg-[#5856d6]/15 text-[#4240b3] border-[#5856d6]/40",
  },
  { key: "pending", label: "待核验", activeCls: "bg-black/[0.08] text-[#1d1d1f] border-black/15" },
  {
    key: "skipped_duplicate",
    label: "排除重复",
    activeCls: "bg-[#ff9500]/15 text-[#b25000] border-[#ff9500]/40",
  },
];

export function InvoiceInspectorPanel({ current }: { current: InvoiceRow | undefined }) {
  const { updateInvoice, openInvoiceSheet, openOriginalPreview, startPrompt, running } =
    useWorkbenchStore();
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
        点击左侧票据清单中的任意发票，即可在此直接归类、编辑并操作。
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

  const handleSaveText = async () => {
    const ok = await updateInvoice({
      id: current.id,
      projectName: projectName.trim(),
      description: description.trim(),
    });
    if (ok) flashSaved();
  };

  const handleCategory = async (category: InvoiceCategory) => {
    const ok = await updateInvoice({ id: current.id, category });
    if (ok) flashSaved();
  };

  const handleStatus = async (status: InvoiceStatus) => {
    const ok = await updateInvoice({ id: current.id, status });
    if (ok) flashSaved();
  };

  const handleRole = async (role: InvoiceRole) => {
    const ok = await updateInvoice({ id: current.id, role });
    if (ok) flashSaved();
  };

  const handleAskAgent = () => {
    if (running) return;
    void startPrompt(
      `请核验这张发票（销方：${current.vendor}，日期：${current.serviceDate}，金额：¥${current.amountYuan}，号码：${current.invoiceNumber ?? "无"}，说明：${current.description}），确认是否重复、应归入哪类报销以及是否缺配套单据。`,
    );
  };

  return (
    <div className="apple-enter space-y-3 text-[12px]">
      <div className="rounded-[16px] border border-black/[0.06] bg-[#f5f5f7]/70 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
              {current.vendor}
            </div>
            <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              ¥{current.amountYuan}
            </div>
            {current.role === "substitute" && current.ticketFaceYuan && (
              <div className="mt-0.5 text-[11px] text-[#5856d6]">
                替票票面 ¥{current.ticketFaceYuan}
                {current.actualPaidYuan ? ` · 原实付 ¥${current.actualPaidYuan}` : ""}
              </div>
            )}
          </div>
          {savedFlash && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[11px] font-medium text-[#1d7a36]">
              <Check className="h-3 w-3" />
              已保存
            </span>
          )}
        </div>

        <dl className="mt-3 divide-y divide-black/[0.05] rounded-xl bg-white px-3 py-0.5 text-[11.5px]">
          <div className="flex justify-between py-1.5">
            <dt className="text-[#86868b]">业务日期</dt>
            <dd className="apple-num font-medium text-[#1d1d1f]">{current.serviceDate}</dd>
          </div>
          <div className="flex justify-between py-1.5">
            <dt className="text-[#86868b]">发票号码</dt>
            <dd className="apple-num font-medium text-[#1d1d1f]">{current.invoiceNumber ?? "—"}</dd>
          </div>
          <div className="flex justify-between py-1.5">
            <dt className="text-[#86868b]">配套行程单</dt>
            <dd className="font-medium text-[#1d1d1f]">
              {current.hasItinerary ? "已关联" : "无 / 不适用"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="space-y-3 rounded-[16px] border border-black/[0.06] bg-white p-3.5">
        <div>
          <div className="mb-1.5 text-[11px] font-medium text-[#6e6e73]">票据角色（防混票）</div>
          <div className="grid grid-cols-3 gap-1.5">
            {ROLE_OPTIONS.map((opt) => {
              const active = (current.role ?? "normal") === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void handleRole(opt.key)}
                  className={`apple-ease rounded-[10px] border px-2 py-1.5 text-[11px] font-medium ${
                    active
                      ? "border-[#5856d6]/40 bg-[#5856d6]/10 text-[#4240b3]"
                      : "border-black/[0.07] bg-[#f5f5f7]/60 text-[#424245] hover:bg-[#f5f5f7]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-medium text-[#6e6e73]">报销分类</div>
          <div className="grid grid-cols-2 gap-1.5">
            {CATEGORY_OPTIONS.map((opt) => {
              const active = current.category === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void handleCategory(opt.key)}
                  className={`apple-ease rounded-[10px] border px-2.5 py-1.5 text-[11.5px] font-medium ${
                    active
                      ? "border-[#0071e3]/40 bg-[#0071e3]/10 text-[#0071e3]"
                      : "border-black/[0.07] bg-[#f5f5f7]/60 text-[#424245] hover:bg-[#f5f5f7]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-medium text-[#6e6e73]">核验状态</div>
          <div className="grid grid-cols-2 gap-1.5">
            {STATUS_OPTIONS.map((opt) => {
              const active = current.status === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void handleStatus(opt.key)}
                  className={`apple-ease rounded-[10px] border px-2.5 py-1.5 text-[11.5px] font-medium ${
                    active
                      ? opt.activeCls
                      : "border-black/[0.07] bg-[#f5f5f7]/60 text-[#424245] hover:bg-[#f5f5f7]"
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
            className="w-full rounded-[10px] border border-black/[0.09] bg-[#f5f5f7]/60 px-2.5 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]/50 focus:bg-white"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">用途 / 摘要说明</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (dirty) void handleSaveText();
            }}
            className="w-full resize-none rounded-[10px] border border-black/[0.09] bg-[#f5f5f7]/60 px-2.5 py-1.5 text-[12px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3]/50 focus:bg-white"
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
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => openOriginalPreview(current.id)}
          className="apple-ease inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-2 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
        >
          <Eye className="h-3.5 w-3.5 text-[#0071e3]" />
          预览原始发票{current.hasItinerary ? "与行程单" : ""}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => openInvoiceSheet(current.category)}
            className="apple-ease inline-flex items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-2 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#1d7a36]" />
            查看贴票单
          </button>
          <button
            type="button"
            disabled={running}
            onClick={handleAskAgent}
            className="apple-ease inline-flex items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-2 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.06] active:scale-[0.98] disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            让助手核验
          </button>
        </div>
      </div>
    </div>
  );
}
