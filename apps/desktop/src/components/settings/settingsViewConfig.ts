import { Building2, Cpu, Mail, Palette, RefreshCw, SlidersHorizontal } from "lucide-react";
import { APP_VERSION } from "../../lib/updaterApi";
import {
  type AppConfigSummary,
  DEFAULT_WORKFLOW_PREFERENCES,
  type DesktopStatus,
} from "../../types/agui";
import type { SettingsPayload } from "../../types/settings";

export const EMPTY_SETTINGS: SettingsPayload = {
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
  mailAccounts: [],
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
  workflow: DEFAULT_WORKFLOW_PREFERENCES,
};

export type ConnectionIssue = "none" | "outdated" | "offline";
export type SettingsTab =
  | "connections"
  | "workflow"
  | "engine"
  | "profile"
  | "appearance"
  | "updates";

export interface SettingsNavItem {
  key: SettingsTab;
  label: string;
  sub: string;
  ready: boolean;
  icon: typeof Mail;
}

export function buildSettingsNavItems(
  activeStatus: DesktopStatus | null,
  settings: SettingsPayload,
  themeName: string,
): SettingsNavItem[] {
  const profileReady = Boolean(
    settings.profile.name.trim() && settings.profile.name.trim() !== "张三",
  );
  const hasMail = Boolean(
    activeStatus?.hasMailSource ||
      activeStatus?.hasFeishuMail ||
      settings.mailAccounts.some((acc) => acc.enabled),
  );
  const hasApproval = Boolean(activeStatus?.hasFeishuApproval);
  const connSub =
    hasMail && hasApproval
      ? "邮箱与在线审批已就绪"
      : hasMail
        ? "收票邮箱已连接"
        : hasApproval
          ? "在线审批已连接"
          : "本地模式（可选连接）";
  return [
    {
      key: "connections",
      label: "连接与集成",
      sub: connSub,
      ready: hasMail || hasApproval,
      icon: Mail,
    },
    {
      key: "workflow",
      label: "报销流程偏好",
      sub: (settings.workflow?.useFeishuApproval ?? true) ? "在线审批 + 本地归档" : "纯本地归档",
      ready: true,
      icon: SlidersHorizontal,
    },
    {
      key: "engine",
      label: "大模型配置",
      sub: activeStatus?.hasLlm ? settings.llm.model || "已连接" : "待配置模型",
      ready: Boolean(activeStatus?.hasLlm),
      icon: Cpu,
    },
    {
      key: "profile",
      label: "个人与开票抬头",
      sub: profileReady ? settings.profile.name : "待完善档案",
      ready: profileReady,
      icon: Building2,
    },
    {
      key: "appearance",
      label: "外观主题",
      sub: themeName,
      ready: true,
      icon: Palette,
    },
    {
      key: "updates",
      label: "应用更新",
      sub: `v${APP_VERSION}`,
      ready: true,
      icon: RefreshCw,
    },
  ];
}

export function normalizeSettings(payload: SettingsPayload): SettingsPayload {
  return {
    ...payload,
    workflow: { ...DEFAULT_WORKFLOW_PREFERENCES, ...payload.workflow },
  };
}

export function toAppConfigSummary(payload: SettingsPayload): AppConfigSummary {
  return {
    profile: { ...payload.profile },
    company: {
      buyer_name: payload.company.buyerName,
      buyer_tax_id: payload.company.buyerTaxId,
    },
    allowed_download_domains: [...payload.allowedDownloadDomains],
    workflow: { ...DEFAULT_WORKFLOW_PREFERENCES, ...payload.workflow },
  };
}
