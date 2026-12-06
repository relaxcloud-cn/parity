import { Check, ExternalLink, FileSpreadsheet, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type DiscoveredApprovalTemplate,
  fetchFeishuApprovalTemplates,
  updateSettings,
} from "../../lib/settingsApi";
import type { SettingsPayload } from "../../types/settings";

interface Props {
  connected: boolean;
  currentCode: string;
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

let cachedTemplates: DiscoveredApprovalTemplate[] = [];
let cachedOpenId: string | undefined;

export function FeishuApprovalTemplatePicker({
  connected,
  currentCode,
  disabled,
  onUpdated,
  onNotice,
}: Props) {
  const [templates, setTemplates] = useState<DiscoveredApprovalTemplate[]>(cachedTemplates);
  const [manualExpanded, setManualExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [grantUrl, setGrantUrl] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [discoveredOpenId, setDiscoveredOpenId] = useState<string | undefined>(cachedOpenId);

  const isExpanded = manualExpanded || !currentCode;

  const loadTemplates = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setHint(null);
    setGrantUrl(null);
    try {
      const res = await fetchFeishuApprovalTemplates();
      cachedOpenId = res.userOpenId;
      setDiscoveredOpenId(res.userOpenId);
      if (!res.ok) {
        setHint(res.message ?? "未能拉取审批模板");
        setGrantUrl(res.grantUrl ?? null);
        cachedTemplates = [];
        setTemplates([]);
        return;
      }
      cachedTemplates = res.templates;
      setTemplates(res.templates);
      if (res.templates.length === 0) {
        setHint("暂未从近期审批记录中发现报销模板，可在下方「配置应用凭证」中手动填入模板编号。");
      }
    } catch (err) {
      setHint(err instanceof Error ? err.message : "拉取飞书审批模板失败");
    } finally {
      setLoading(false);
    }
  }, [connected]);

  useEffect(() => {
    if (connected && isExpanded && cachedTemplates.length === 0) {
      void loadTemplates();
    }
  }, [connected, isExpanded, loadTemplates]);

  const selectTemplate = async (tpl: DiscoveredApprovalTemplate) => {
    setSavingCode(tpl.approvalCode);
    try {
      const feishuPatch = discoveredOpenId
        ? { approvalCode: tpl.approvalCode, userOpenId: discoveredOpenId }
        : { approvalCode: tpl.approvalCode };
      const next = await updateSettings({ feishu: feishuPatch });
      onUpdated(next);
      setManualExpanded(false);
      onNotice("success", `已绑定飞书审批模板「${tpl.approvalName}」`);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "绑定审批模板失败");
    } finally {
      setSavingCode(null);
    }
  };

  if (!connected) return null;

  const selectedTpl = templates.find((t) => t.approvalCode === currentCode);
  if (currentCode && !manualExpanded) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-border bg-muted px-3.5 py-2.5 text-[12px]">
        <span className="inline-flex items-center gap-2 text-primary">
          <FileSpreadsheet className="h-3.5 w-3.5 text-success" />
          <span className="text-secondary">已绑定审批模板：</span>
          <strong className="font-semibold">{selectedTpl?.approvalName ?? "费用报销审批"}</strong>
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setManualExpanded(true)}
          className="rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-accent shadow-xs hover:bg-accent-muted"
        >
          更换模板
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-border bg-muted p-3.5 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-primary">
          <FileSpreadsheet className="h-3.5 w-3.5 text-accent" />
          自动发现飞书报销审批模板
        </span>
        <div className="flex items-center gap-1.5">
          {currentCode && (
            <button
              type="button"
              onClick={() => setManualExpanded(false)}
              className="rounded-full px-2 py-1 text-[11px] font-medium text-secondary hover:bg-card"
            >
              收起
            </button>
          )}
          <button
            type="button"
            disabled={disabled || loading}
            onClick={() => void loadTemplates()}
            className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-secondary shadow-xs hover:bg-muted disabled:opacity-45"
          >
            {loading ? (
              <Loader2 className="h-3 w-3 animate-spin text-accent" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            {loading ? "拉取中…" : "重新拉取"}
          </button>
        </div>
      </div>

      {hint && (
        <div className="mt-2.5 rounded-xl border border-warning bg-warning-muted px-3 py-2.5 text-[11.5px] text-warning">
          <p className="leading-relaxed">{hint}</p>
          {grantUrl && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <a
                href={grantUrl}
                target="_blank"
                rel="noreferrer"
                className="transition-colors inline-flex items-center gap-1 rounded-full bg-accent-bg px-3 py-1 text-[11px] font-medium text-on-accent hover:opacity-90"
              >
                <ExternalLink className="h-3 w-3" />
                一键去飞书开放平台开通权限
              </a>
              <button
                type="button"
                onClick={() => void loadTemplates()}
                className="rounded-full border border-border bg-card px-3 py-1 text-[11px] font-medium text-primary hover:bg-muted"
              >
                已开通，重新拉取
              </button>
            </div>
          )}
        </div>
      )}

      {templates.length > 0 && (
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {templates.map((tpl) => {
            const active = currentCode === tpl.approvalCode;
            const busy = savingCode === tpl.approvalCode;
            return (
              <button
                key={tpl.approvalCode}
                type="button"
                disabled={disabled || busy}
                onClick={() => void selectTemplate(tpl)}
                className={`transition-colors flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left ${
                  active
                    ? "border-accent bg-accent-muted text-accent"
                    : "border-border bg-card text-primary hover:border-accent"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{tpl.approvalName}</div>
                  <div className="tabular-nums text-[10.5px] text-secondary">
                    近期使用 {tpl.recentCount} 次
                  </div>
                </div>
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
                ) : active ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
