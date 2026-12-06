import { AlertCircle, ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SettingsApiError, fetchSettings } from "../../lib/settingsApi";
import { getThemePreset, useThemeStore } from "../../lib/theme";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { DEFAULT_WORKFLOW_PREFERENCES, type DesktopStatus } from "../../types/agui";
import type { SettingsPayload } from "../../types/settings";
import { AppUpdateSettingsCard } from "../settings/AppUpdateSettingsCard";
import { FeishuSettingsCard } from "../settings/FeishuSettingsCard";
import { LlmSettingsCard } from "../settings/LlmSettingsCard";
import { MailAccountsSettingsCard } from "../settings/MailAccountsSettingsCard";
import { ProfileSettingsCard } from "../settings/ProfileSettingsCard";
import { ThemeSettingsCard } from "../settings/ThemeSettingsCard";
import { WorkflowPreferencesCard } from "../settings/WorkflowPreferencesCard";
import {
  type ConnectionIssue,
  EMPTY_SETTINGS,
  type SettingsTab,
  buildSettingsNavItems,
  normalizeSettings,
  toAppConfigSummary,
} from "../settings/settingsViewConfig";

let cachedSettings: SettingsPayload | null = null;

function markHabitJustOnboarded() {
  try {
    window.sessionStorage.setItem("habit_just_onboarded", "1");
  } catch {
    // ignore
  }
}

function SettingsBanners({
  issue,
  notice,
  onRefresh,
}: {
  issue: ConnectionIssue;
  notice: { kind: "success" | "error"; text: string } | null;
  onRefresh: () => void;
}) {
  return (
    <>
      {issue !== "none" && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#b45309]/20 bg-[#fff8f0] px-4 py-2.5 text-[12px] text-warning">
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
            onClick={onRefresh}
            className="shrink-0 rounded-full border border-[#b45309]/25 bg-card px-2.5 py-1 text-[11px] font-medium text-warning hover:bg-[#fff3e6]"
          >
            重新检测
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[12px] ${
            notice.kind === "success"
              ? "border border-[#15803d]/20 bg-[#f0faf3] text-success"
              : "border border-[#dc2626]/20 bg-[#fff2f2] text-error"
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
    </>
  );
}

export function SettingsView() {
  const { desktopStatus, memories, hydrateFromBackend, setConfig, setDesktopStatus, setActiveNav } =
    useWorkbenchStore();
  const [settings, setSettings] = useState<SettingsPayload>(cachedSettings ?? EMPTY_SETTINGS);
  const [ready, setReady] = useState(cachedSettings !== null);
  const [activeTab, setActiveTab] = useState<SettingsTab>("connections");
  const themeId = useThemeStore((s) => s.themeId);
  const [issue, setIssue] = useState<ConnectionIssue>("none");
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const data = normalizeSettings(await fetchSettings());
      cachedSettings = data;
      setSettings(data);
      setReady(true);
      setConfig(toAppConfigSummary(data));
      setDesktopStatus(data.status);
      setIssue("none");
    } catch (err) {
      setReady(true);
      if (err instanceof SettingsApiError && err.status === 404) {
        setIssue("outdated");
      } else {
        setIssue("offline");
      }
    }
  }, [setConfig, setDesktopStatus]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (!notice || notice.kind !== "success") return;
    const timer = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const showNotice = useCallback((kind: "success" | "error", text: string) => {
    setNotice({ kind, text });
  }, []);

  const handleUpdated = useCallback(
    (rawNext: SettingsPayload) => {
      const next = normalizeSettings(rawNext);
      cachedSettings = next;
      const wasLlmReady = Boolean(desktopStatus?.hasLlm || settings.status.hasLlm);
      setSettings(next);
      setConfig(toAppConfigSummary(next));
      setDesktopStatus(next.status);
      setIssue("none");
      // 首次接好大模型且尚未建立报销习惯时，主动引导进入习惯对话访谈
      if (!wasLlmReady && next.status.hasLlm && memories.length === 0) {
        markHabitJustOnboarded();
        setActiveNav("memory");
      }
    },
    [
      desktopStatus?.hasLlm,
      memories.length,
      setActiveNav,
      setConfig,
      setDesktopStatus,
      settings.status.hasLlm,
    ],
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
  const navItems = buildSettingsNavItems(activeStatus, settings, getThemePreset(themeId).name);

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl gap-4 overflow-hidden px-1 pb-2">
      <aside className="border border-border bg-card shadow-xs flex w-[224px] shrink-0 flex-col gap-1 self-start rounded-[20px] p-2.5">
        <div className="px-2.5 py-1.5 text-[11px] font-semibold tracking-[0.02em] text-secondary">
          系统设置
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveTab(item.key);
                setNotice(null);
              }}
              className={`transition-colors flex items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left ${
                active ? "bg-accent-muted text-accent" : "text-primary hover:bg-muted"
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  active ? "bg-accent-bg text-white" : "bg-muted text-secondary"
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[12.5px] font-semibold">{item.label}</span>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.ready ? "bg-[#16a34a]" : "bg-[#d97706]"
                    }`}
                  />
                </div>
                <div className="truncate text-[11px] text-secondary">{item.sub}</div>
              </div>
            </button>
          );
        })}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto pr-1 pb-6">
        <SettingsBanners issue={issue} notice={notice} onRefresh={handleRefresh} />

        {activeStatus?.hasLlm && memories.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent bg-accent-muted px-4 py-3 text-[12.5px]">
            <div className="flex items-center gap-2 text-primary">
              <Sparkles className="h-4 w-4 shrink-0 text-accent" />
              <span>
                智能引擎已就绪，建议先配置常驻城市、出差项目与加班交通口径，后续核验将自动适用。
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                markHabitJustOnboarded();
                setActiveNav("memory");
              }}
              className="transition-colors inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-on-accent hover:opacity-90"
            >
              配置报销记忆
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {ready && activeTab === "connections" && (
          <>
            <FeishuSettingsCard
              status={activeStatus}
              feishu={settings.feishu}
              disabled={disabled}
              onUpdated={handleUpdated}
              onStatusChanged={handleStatusChanged}
              onNotice={showNotice}
            />
            <MailAccountsSettingsCard
              accounts={settings.mailAccounts}
              disabled={disabled}
              onUpdated={handleUpdated}
              onNotice={showNotice}
            />
          </>
        )}

        {activeTab === "workflow" && (
          <WorkflowPreferencesCard
            workflow={settings.workflow ?? DEFAULT_WORKFLOW_PREFERENCES}
            feishuConfigured={Boolean(settings.feishu.approvalCode && activeStatus?.hasFeishuMail)}
            disabled={disabled}
            onUpdated={handleUpdated}
            onNotice={showNotice}
          />
        )}

        {activeTab === "engine" && (
          <LlmSettingsCard
            status={activeStatus}
            llm={settings.llm}
            disabled={disabled}
            onRefresh={handleRefresh}
            onUpdated={handleUpdated}
            onNotice={showNotice}
          />
        )}

        {activeTab === "profile" && (
          <ProfileSettingsCard
            profile={settings.profile}
            company={settings.company}
            allowedDownloadDomains={settings.allowedDownloadDomains}
            defaultAllowedDownloadDomains={settings.defaultAllowedDownloadDomains}
            disabled={disabled}
            onUpdated={handleUpdated}
            onNotice={showNotice}
          />
        )}

        {activeTab === "appearance" && (
          <ThemeSettingsCard onChanged={(msg) => showNotice("success", msg)} />
        )}

        {activeTab === "updates" && <AppUpdateSettingsCard onNotice={showNotice} />}
      </div>
    </div>
  );
}
