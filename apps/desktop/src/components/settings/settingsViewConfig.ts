import { Building2, Cpu, Mail, Palette, RefreshCw, SlidersHorizontal } from "lucide-react";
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
  ready: boolean;
  icon: typeof Mail;
}

export function buildSettingsNavItems(
  activeStatus: DesktopStatus | null,
  settings: SettingsPayload,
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
  return [
    { key: "connections", label: "连接与集成", ready: hasMail || hasApproval, icon: Mail },
    { key: "workflow", label: "报销流程偏好", ready: true, icon: SlidersHorizontal },
    { key: "engine", label: "大模型配置", ready: Boolean(activeStatus?.hasLlm), icon: Cpu },
    { key: "profile", label: "个人与开票抬头", ready: profileReady, icon: Building2 },
    { key: "appearance", label: "外观主题", ready: true, icon: Palette },
    { key: "updates", label: "应用更新", ready: true, icon: RefreshCw },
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
