import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SettingsApiError, fetchSettings } from "../../lib/settingsApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { DesktopStatus } from "../../types/agui";
import type { SettingsPayload } from "../../types/settings";
import { FeishuSettingsCard } from "../settings/FeishuSettingsCard";
import { LlmSettingsCard } from "../settings/LlmSettingsCard";
import { ProfileSettingsCard } from "../settings/ProfileSettingsCard";

const EMPTY_SETTINGS: SettingsPayload = {
  status: {
    hasLlm: false,
    hasFeishuMail: false,
    hasFeishuApproval: false,
    dbPath: "",
  },
  feishu: {
    appId: "",
    hasAppSecret: false,
    appSecretMasked: "",
    approvalCode: "",
    userOpenId: "",
    tokenExpiresAt: null,
  },
  llm: {
    apiBase: "",
    model: "",
    hasApiKey: false,
    apiKeyMasked: "",
  },
  profile: { name: "", department: "", title: "" },
  company: { buyerName: "", buyerTaxId: "" },
  allowedDownloadDomains: [],
  defaultAllowedDownloadDomains: [],
};

type ConnectionIssue = "none" | "outdated" | "offline";

export function SettingsView() {
  const { desktopStatus, hydrateFromBackend, setDesktopStatus } = useWorkbenchStore();
  const [settings, setSettings] = useState<SettingsPayload>(EMPTY_SETTINGS);
  const [issue, setIssue] = useState<ConnectionIssue>("none");
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const data = await fetchSettings();
      setSettings(data);
      setDesktopStatus(data.status);
      setIssue("none");
    } catch (err) {
      if (err instanceof SettingsApiError && err.status === 404) {
        setIssue("outdated");
      } else {
        setIssue("offline");
      }
    }
  }, [setDesktopStatus]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const showNotice = useCallback((kind: "success" | "error", text: string) => {
    setNotice({ kind, text });
  }, []);

  const handleUpdated = useCallback(
    (next: SettingsPayload) => {
      setSettings(next);
      setDesktopStatus(next.status);
      setIssue("none");
    },
    [setDesktopStatus],
  );

  const handleStatusChanged = useCallback(
    (status: DesktopStatus) => {
      setSettings((prev) => ({ ...prev, status }));
      setDesktopStatus(status);
      void loadSettings();
    },
    [setDesktopStatus, loadSettings],
  );

  const handleRefresh = () => {
    setNotice(null);
    void hydrateFromBackend();
    void loadSettings();
  };

  const disabled = issue !== "none";
  const activeStatus = disabled ? desktopStatus : settings.status;

  return (
    <div className="apple-enter mx-auto flex h-full max-w-3xl flex-col gap-3.5 overflow-y-auto pb-6">
      {issue !== "none" && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#b25000]/20 bg-[#fff8f0] px-4 py-2.5 text-[12px] text-[#b25000]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {issue === "outdated"
                ? "本地服务正在运行旧版本，暂不支持在线保存设置。请重启本地服务后点击右侧刷新。"
                : "尚未连接到本地服务，设置项暂为只读模式。启动本地服务后点击右侧刷新。"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="shrink-0 rounded-full border border-[#b25000]/25 bg-white px-2.5 py-1 text-[11px] font-medium text-[#b25000] hover:bg-[#fff3e6]"
          >
            重新检测
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[12px] ${
            notice.kind === "success"
              ? "border border-[#1d7a36]/20 bg-[#f0faf3] text-[#1d7a36]"
              : "border border-[#d70015]/20 bg-[#fff2f2] text-[#d70015]"
          }`}
        >
          {notice.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <FeishuSettingsCard
        status={activeStatus}
        feishu={settings.feishu}
        disabled={disabled}
        onUpdated={handleUpdated}
        onStatusChanged={handleStatusChanged}
        onNotice={showNotice}
      />

      <LlmSettingsCard
        status={activeStatus}
        llm={settings.llm}
        disabled={disabled}
        onRefresh={handleRefresh}
        onUpdated={handleUpdated}
        onNotice={showNotice}
      />

      <ProfileSettingsCard
        profile={settings.profile}
        company={settings.company}
        allowedDownloadDomains={settings.allowedDownloadDomains}
        defaultAllowedDownloadDomains={settings.defaultAllowedDownloadDomains}
        disabled={disabled}
        onUpdated={handleUpdated}
        onNotice={showNotice}
      />
    </div>
  );
}
