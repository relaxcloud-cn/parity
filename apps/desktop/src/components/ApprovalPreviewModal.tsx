import { AlertTriangle, CheckCircle2, Loader2, Settings, ShieldCheck, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  type ApprovalPreviewField,
  type ApprovalPreviewPayload,
  fetchApprovalPreview,
  submitFeishuApproval,
} from "../lib/approvalApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import {
  ApprovalModalFooter,
  ApprovalPacketSidebar,
  buildApprovalPackets,
} from "./ApprovalBatchSelector";
import { ApprovalFieldPreview } from "./ApprovalFieldPreview";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function ApprovalPreviewModal({ open, onClose }: Props) {
  const { invoices, hydrateFromBackend, setActiveNav } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      hydrateFromBackend: s.hydrateFromBackend,
      setActiveNav: s.setActiveNav,
    })),
  );
  const candidates = useMemo(
    () => invoices.filter((inv) => inv.status === "confirmed"),
    [invoices],
  );
  const splitPackets = useMemo(() => buildApprovalPackets(candidates, false), [candidates]);
  const [mergeAll, setMergeAll] = useState(false);
  const packets = useMemo(
    () => (mergeAll ? buildApprovalPackets(candidates, true) : splitPackets),
    [candidates, mergeAll, splitPackets],
  );
  const [activePacketIdx, setActivePacketIdx] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<ApprovalPreviewPayload | null>(null);
  const [fields, setFields] = useState<ApprovalPreviewField[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    code: string;
    label: string;
    count: number;
    totalYuan: string;
  } | null>(null);

  const safePacketIdx = activePacketIdx < packets.length ? activePacketIdx : 0;
  const activePacket = packets[safePacketIdx];

  useEffect(() => {
    if (!open) return;
    setMergeAll(false);
    setActivePacketIdx(0);
    setArmed(false);
    setError(null);
    setSubmittedInfo(null);
  }, [open]);

  const activePacketKey = activePacket?.key ?? "";
  const activePacketIdsSig = activePacket?.invoices.map((i) => i.id).join(",") ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: sync selection when active packet changes
  useEffect(() => {
    if (!open || submittedInfo) return;
    setSelectedIds(activePacket ? activePacket.invoices.map((i) => i.id) : []);
  }, [open, activePacketKey, activePacketIdsSig, submittedInfo]);

  useEffect(() => {
    if (!open || submittedInfo) return;
    if (selectedIds.length === 0) {
      setPreview(null);
      setFields([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setArmed(false);
    setError(null);
    setLoading(true);
    void fetchApprovalPreview(selectedIds)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setFields(data.fields);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "加载审批预览失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedIds, submittedInfo]);

  if (!open) return null;

  const updateField = (id: string, value: unknown) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, value } : f)));
    setArmed(false);
  };

  const handleSubmit = async () => {
    if (!preview || selectedIds.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const submitWidgets = fields
        .filter((f) => f.widgetType !== "formula" && f.widgetType !== "attachmentV2")
        .map((f) => ({ id: f.id, type: f.widgetType, value: f.value }));
      const res = await submitFeishuApproval(preview.invoiceIds, JSON.stringify(submitWidgets));
      setSubmittedInfo({
        code: res.instanceCode,
        label: activePacket?.label ?? "报销审批",
        count: preview.invoiceCount,
        totalYuan: preview.totalYuan,
      });
      await hydrateFromBackend();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交飞书审批失败");
      setArmed(false);
    } finally {
      setSubmitting(false);
    }
  };

  const continueNextBatch = () => {
    setSubmittedInfo(null);
    setActivePacketIdx(0);
    setArmed(false);
    setError(null);
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs">
      <div className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-[24px] bg-card shadow-[0_24px_64px_rgba(0,0,0,0.22)]">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-muted text-accent">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[14.5px] font-semibold text-primary">
                {preview ? `${preview.approvalName} · 分批提交核对` : "飞书报销审批预览"}
              </h3>
              <p className="tabular-nums text-[11.5px] text-secondary">
                {activePacket
                  ? `当前核对：${activePacket.label}（${selectedIds.length} 笔）`
                  : `共 ${candidates.length} 笔待提交票据`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {preview && !submittedInfo && (
              <div className="text-right">
                <div className="text-[10.5px] text-secondary">本单合计</div>
                <div className="tabular-nums text-[18px] leading-tight font-bold text-primary">
                  ¥{preview.totalYuan}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-secondary hover:bg-muted hover:text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {!submittedInfo && (
            <ApprovalPacketSidebar
              packets={packets}
              activePacketIdx={safePacketIdx}
              mergeAll={mergeAll}
              canSplit={splitPackets.length > 1}
              selectedIds={selectedIds}
              attachments={preview?.attachments ?? []}
              disabled={submitting}
              onToggleMerge={(m) => {
                setMergeAll(m);
                setActivePacketIdx(0);
              }}
              onPacketChange={setActivePacketIdx}
              onChangeSelected={setSelectedIds}
            />
          )}

          <ApprovalPreviewBody
            loading={loading}
            preview={preview}
            fields={fields}
            error={error}
            selectedCount={selectedIds.length}
            remainingCount={candidates.length}
            submittedInfo={submittedInfo}
            onChangeField={updateField}
            onOpenSettings={() => {
              onClose();
              setActiveNav("settings");
            }}
          />
        </div>

        <ApprovalModalFooter
          submitted={Boolean(submittedInfo)}
          remainingCount={candidates.length}
          canSubmit={Boolean(preview?.hasFeishuApproval && selectedIds.length > 0)}
          armed={armed}
          submitting={submitting}
          onClose={onClose}
          onContinueNext={continueNextBatch}
          onArm={() => setArmed(true)}
          onSubmit={() => void handleSubmit()}
        />
      </div>
    </div>
  );
}

function ApprovalPreviewBody({
  loading,
  preview,
  fields,
  error,
  selectedCount,
  remainingCount,
  submittedInfo,
  onChangeField,
  onOpenSettings,
}: {
  loading: boolean;
  preview: ApprovalPreviewPayload | null;
  fields: ApprovalPreviewField[];
  error: string | null;
  selectedCount: number;
  remainingCount: number;
  submittedInfo: { code: string; label: string; count: number; totalYuan: string } | null;
  onChangeField: (id: string, value: unknown) => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="relative flex-1 overflow-y-auto px-5 py-4">
      {loading && !preview && (
        <div className="flex items-center justify-center gap-2 py-16 text-[12.5px] text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          正在拉取飞书审批模板并生成表单…
        </div>
      )}

      {loading && preview && (
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-accent-muted px-3 py-1 text-[11px] font-medium text-accent">
          <Loader2 className="h-3 w-3 animate-spin" />
          正在同步本单表单字段…
        </div>
      )}

      {!loading && !submittedInfo && selectedCount === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-muted py-12 text-center text-[12px] text-secondary">
          请在左侧至少勾选 1 笔票据用于本次提单
        </div>
      )}

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-error bg-error-muted px-3.5 py-2.5 text-[12px] text-error">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {submittedInfo && (
        <div className="mx-auto my-8 max-w-lg rounded-2xl border border-success bg-success-muted p-5 text-[12.5px] text-success">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <CheckCircle2 className="h-5 w-5" />
            已提交「{submittedInfo.label}」（{submittedInfo.count} 笔 · ¥{submittedInfo.totalYuan}）
          </div>
          <p className="tabular-nums mt-2 text-[12px] text-success/85">
            审批单号：{submittedInfo.code} · 已同步入报销台账。
            {remainingCount > 0
              ? ` 当前批次还有 ${remainingCount} 笔待提单，点击右下角即可继续提交下一单。`
              : " 本批次可报销票据已全部提交完毕。"}
          </p>
        </div>
      )}

      {preview && !submittedInfo && (
        <div className={loading ? "opacity-60 transition-opacity" : ""}>
          {!preview.hasFeishuApproval && (
            <div className="mb-3.5 flex items-center justify-between gap-2 rounded-xl border border-warning bg-[#fffaf0] px-3.5 py-2.5 text-[12px] text-[#8a4600]">
              <span>尚未在偏好设置中点选飞书「费用报销」模板，选定后即可一键真实提单。</span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-card px-3 py-1 text-[11.5px] font-medium text-accent shadow-xs"
              >
                <Settings className="h-3 w-3" />
                去选择模板
              </button>
            </div>
          )}

          <ApprovalFieldPreview fields={fields} onChangeField={onChangeField} />
        </div>
      )}
    </div>
  );
}
