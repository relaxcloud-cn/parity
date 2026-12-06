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

export function FeishuApprovalTemplatePicker({
  connected,
  currentCode,
  disabled,
  onUpdated,
  onNotice,
}: Props) {
  const [templates, setTemplates] = useState<DiscoveredApprovalTemplate[]>([]);
  const [expanded, setExpanded] = useState(!currentCode);
  const [loading, setLoading] = useState(false);
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [grantUrl, setGrantUrl] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [discoveredOpenId, setDiscoveredOpenId] = useState<string | undefined>(undefined);

  const loadTemplates = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setHint(null);
    setGrantUrl(null);
    try {
      const res = await fetchFeishuApprovalTemplates();
      setDiscoveredOpenId(res.userOpenId);
      if (!res.ok) {
        setHint(res.message ?? "未能拉取审批模板");
        setGrantUrl(res.grantUrl ?? null);
        setTemplates([]);
        return;
      }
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
    if (connected) void loadTemplates();
  }, [connected, loadTemplates]);

  const selectTemplate = async (tpl: DiscoveredApprovalTemplate) => {
    setSavingCode(tpl.approvalCode);
    try {
      const feishuPatch = discoveredOpenId
        ? { approvalCode: tpl.approvalCode, userOpenId: discoveredOpenId }
        : { approvalCode: tpl.approvalCode };
      const next = await updateSettings({ feishu: feishuPatch });
      onUpdated(next);
      setExpanded(false);
      onNotice("success", `已绑定飞书审批模板「${tpl.approvalName}」`);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "绑定审批模板失败");
    } finally {
      setSavingCode(null);
    }
  };

  if (!connected) return null;

  const selectedTpl = templates.find((t) => t.approvalCode === currentCode);
  if (currentCode && !expanded) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-black/[0.06] bg-[#fbfbfd] px-3.5 py-2.5 text-[12px]">
        <span className="inline-flex items-center gap-2 text-[#1d1d1f]">
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#1d7a36]" />
          <span className="text-[#6e6e73]">已绑定审批模板：</span>
          <strong className="font-semibold">{selectedTpl?.approvalName ?? "费用报销审批"}</strong>
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setExpanded(true)}
          className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#0071e3] shadow-xs hover:bg-[#f5f9ff]"
        >
          更换模板
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-black/[0.06] bg-[#fbfbfd] p-3.5 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#1d1d1f]">
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#0071e3]" />
          自动发现飞书报销审批模板
        </span>
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void loadTemplates()}
          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] shadow-xs hover:bg-[#f5f5f7] disabled:opacity-45"
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          {loading ? "拉取中…" : "重新拉取"}
        </button>
      </div>

      {hint && (
        <div className="mt-2.5 rounded-xl border border-[#ff9500]/25 bg-[#fffaf0] px-3 py-2.5 text-[11.5px] text-[#8a4600]">
          <p className="leading-relaxed">{hint}</p>
          {grantUrl && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <a
                href={grantUrl}
                target="_blank"
                rel="noreferrer"
                className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed]"
              >
                <ExternalLink className="h-3 w-3" />
                一键去飞书开放平台开通权限
              </a>
              <button
                type="button"
                onClick={() => void loadTemplates()}
                className="rounded-full border border-black/[0.1] bg-white px-3 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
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
                className={`apple-ease flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left ${
                  active
                    ? "border-[#0071e3]/45 bg-[#f5f9ff] text-[#0071e3]"
                    : "border-black/[0.07] bg-white text-[#1d1d1f] hover:border-[#0071e3]/30"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{tpl.approvalName}</div>
                  <div className="apple-num text-[10.5px] text-[#86868b]">
                    近期使用 {tpl.recentCount} 次
                  </div>
                </div>
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0071e3]" />
                ) : active ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#0071e3]" />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
