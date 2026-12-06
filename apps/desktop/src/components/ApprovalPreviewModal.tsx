import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Paperclip,
  Send,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  type ApprovalPreviewField,
  type ApprovalPreviewPayload,
  fetchApprovalPreview,
  submitFeishuApproval,
} from "../lib/approvalApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

interface Props {
  open: boolean;
  onClose: () => void;
}

function FieldPreviewRow({
  field,
  onChange,
}: {
  field: ApprovalPreviewField;
  onChange: (id: string, value: string) => void;
}) {
  if (field.widgetType === "fieldList" && Array.isArray(field.value)) {
    const rows = field.value as Array<Array<{ name?: string; value?: unknown }>>;
    return (
      <div className="rounded-xl border border-black/[0.06] bg-[#fbfbfd] p-3">
        <div className="text-[11.5px] font-semibold text-[#1d1d1f]">
          {field.name}（共 {rows.length} 条明细）
        </div>
        <div className="mt-2 space-y-1.5">
          {rows.map((cells, idx) => (
            <div
              key={`${field.id}_${idx}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white px-2.5 py-1.5 text-[11.5px] text-[#424245] shadow-2xs"
            >
              <span className="apple-num font-medium text-[#86868b]">#{idx + 1}</span>
              {cells.map((c, ci) => (
                <span key={`${field.id}_${idx}_${ci}`}>
                  <span className="text-[#86868b]">{c.name}：</span>
                  <span className="font-medium text-[#1d1d1f]">{String(c.value ?? "")}</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (field.widgetType === "attachmentV2") return null;

  const strVal = typeof field.value === "string" ? field.value : String(field.value ?? "");
  const inputId = `approval_field_${field.id}`;
  return (
    <div className="block">
      <label htmlFor={inputId} className="text-[11.5px] font-medium text-[#6e6e73]">
        {field.name}
      </label>
      {field.widgetType === "textarea" ? (
        <textarea
          id={inputId}
          rows={4}
          value={strVal}
          disabled={!field.editable}
          onChange={(e) => onChange(field.id, e.target.value)}
          className="mt-1 w-full rounded-xl border border-black/[0.09] bg-white px-3 py-2 text-[12px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3] disabled:bg-[#f5f5f7]"
        />
      ) : (
        <input
          id={inputId}
          type="text"
          value={strVal}
          disabled={!field.editable}
          onChange={(e) => onChange(field.id, e.target.value)}
          className="apple-num mt-1 w-full rounded-xl border border-black/[0.09] bg-white px-3 py-1.5 text-[12.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3] disabled:bg-[#f5f5f7] disabled:font-semibold"
        />
      )}
    </div>
  );
}

export function ApprovalPreviewModal({ open, onClose }: Props) {
  const { hydrateFromBackend, setActiveNav } = useWorkbenchStore(
    useShallow((s) => ({
      hydrateFromBackend: s.hydrateFromBackend,
      setActiveNav: s.setActiveNav,
    })),
  );
  const [preview, setPreview] = useState<ApprovalPreviewPayload | null>(null);
  const [fields, setFields] = useState<ApprovalPreviewField[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setArmed(false);
    setError(null);
    setSubmittedCode(null);
    setLoading(true);
    void fetchApprovalPreview()
      .then((data) => {
        setPreview(data);
        setFields(data.fields);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载审批预览失败"))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const updateField = (id: string, value: string) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, value } : f)));
    setArmed(false);
  };

  const handleSubmit = async () => {
    if (!preview) return;
    setSubmitting(true);
    setError(null);
    try {
      const submitWidgets = fields
        .filter((f) => f.widgetType !== "formula" && f.widgetType !== "attachmentV2")
        .map((f) => ({ id: f.id, type: f.widgetType, value: f.value }));
      const res = await submitFeishuApproval(preview.invoiceIds, JSON.stringify(submitWidgets));
      setSubmittedCode(res.instanceCode);
      await hydrateFromBackend();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交飞书审批失败");
      setArmed(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs">
      <div className="apple-enter flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_24px_64px_rgba(0,0,0,0.22)]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#1d1d1f]">
                {preview ? `${preview.approvalName} · 提交前预览` : "飞书报销审批预览"}
              </h3>
              {preview && (
                <p className="apple-num text-[11.5px] text-[#6e6e73]">
                  共 {preview.invoiceCount} 笔可报销票据 · 合计 ¥{preview.totalYuan}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-12 text-[12.5px] text-[#6e6e73]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
              正在拉取飞书审批模板并映射本批次票据…
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-[#ff3b30]/20 bg-[#fff5f5] px-3.5 py-2.5 text-[12px] text-[#b42318]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {submittedCode && (
            <div className="rounded-2xl border border-[#34c759]/30 bg-[#f4fbf6] p-4 text-[12.5px] text-[#1d7a36]">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                已成功提交飞书报销审批！
              </div>
              <p className="apple-num mt-1 text-[11.5px] text-[#1d7a36]/85">
                审批单号：{submittedCode} · 已自动标记本批次票据为「已报销」并同步入全局报销台账。
              </p>
            </div>
          )}

          {!loading && preview && !submittedCode && (
            <>
              {!preview.hasFeishuApproval && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#ff9500]/25 bg-[#fffaf0] px-3.5 py-2.5 text-[12px] text-[#8a4600]">
                  <span>尚未在偏好设置中点选飞书「费用报销」模板，选定后即可一键真实提单。</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setActiveNav("settings");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-[#0071e3] shadow-xs"
                  >
                    <Settings className="h-3 w-3" />
                    去选择模板
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {fields.map((field) => (
                  <FieldPreviewRow key={field.id} field={field} onChange={updateField} />
                ))}
              </div>

              <div className="rounded-xl border border-black/[0.06] bg-[#fbfbfd] p-3">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#1d1d1f]">
                  <Paperclip className="h-3.5 w-3.5 text-[#0071e3]" />
                  随单上传附件（{preview.attachments.filter((a) => a.exists).length}/
                  {preview.attachments.length}）
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {preview.attachments.map((att) => (
                    <span
                      key={att.invoiceId}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] ${
                        att.exists
                          ? "bg-white text-[#1d1d1f] shadow-2xs"
                          : "bg-black/[0.04] text-[#86868b]"
                      }`}
                    >
                      <span>{att.fileName}</span>
                      <span className="apple-num text-[#6e6e73]">¥{att.amountYuan}</span>
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-black/[0.06] bg-[#fbfbfd] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-1.5 text-[12px] font-medium text-[#6e6e73] hover:bg-black/[0.05]"
          >
            {submittedCode ? "完成关闭" : "取消"}
          </button>

          {!submittedCode && preview && preview.hasFeishuApproval && (
            <div>
              {!armed ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setArmed(true)}
                  className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-5 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed]"
                >
                  <Send className="h-3.5 w-3.5" />
                  确认无误，提交飞书审批
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#ff3b30] px-5 py-1.5 text-[12px] font-medium text-white hover:bg-[#e02e24] disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {submitting ? "正在上传附件并提交…" : "再次点击确认提交（不可撤销）"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
