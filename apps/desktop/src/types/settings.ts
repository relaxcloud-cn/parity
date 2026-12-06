import type { DesktopStatus, WorkflowPreferences } from "./agui";

export type MailProtocol = "imap" | "pop3";

export interface MailAccountSettings {
  id: string;
  label: string;
  protocol: MailProtocol;
  host: string;
  port: number;
  useTls: boolean;
  username: string;
  hasPassword: boolean;
  passwordMasked: string;
  defaultFolder?: string | null;
  enabled: boolean;
}

export interface MailAccountUpdate {
  id: string;
  label: string;
  protocol: MailProtocol;
  host: string;
  port: number;
  useTls: boolean;
  username: string;
  password?: string;
  defaultFolder?: string | null;
  enabled: boolean;
}

export interface FeishuSettings {
  appId: string;
  hasAppSecret: boolean;
  appSecretMasked: string;
  approvalCode: string;
  userOpenId: string;
  tokenExpiresAt: string | null;
}

export interface LlmSettings {
  apiBase: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
}

export interface ProfileSettings {
  name: string;
  department: string;
  title: string;
}

export interface CompanySettings {
  buyerName: string;
  buyerTaxId: string;
}

export interface SettingsPayload {
  status: DesktopStatus;
  feishu: FeishuSettings;
  mailAccounts: MailAccountSettings[];
  llm: LlmSettings;
  profile: ProfileSettings;
  company: CompanySettings;
  allowedDownloadDomains: string[];
  defaultAllowedDownloadDomains: string[];
  workflow: WorkflowPreferences;
}

export interface UpdateSettingsRequest {
  feishu?: {
    appId?: string;
    appSecret?: string;
    approvalCode?: string;
    userOpenId?: string;
  };
  mailAccounts?: MailAccountUpdate[];
  llm?: {
    apiBase?: string;
    model?: string;
    apiKey?: string;
  };
  profile?: Partial<ProfileSettings>;
  company?: Partial<CompanySettings>;
  allowedDownloadDomains?: string[];
  workflow?: Partial<WorkflowPreferences>;
}

export interface FeishuAuthStartResponse {
  qrSvg: string;
  verificationUri: string;
  userCode: string;
  expiresIn: number;
  interval: number;
}

export interface FeishuAuthPollResponse {
  state: "pending" | "slow_down" | "authorized" | "expired" | "error";
  message?: string;
  status?: DesktopStatus;
}

export interface DiscoveredModel {
  id: string;
  ownedBy?: string;
}

export interface DiscoveredGateway {
  id: string;
  name: string;
  apiBase: string;
  defaultApiKey: string;
  version?: string;
  models: DiscoveredModel[];
}

export interface LlmDiscoverResponse {
  gateways: DiscoveredGateway[];
}
