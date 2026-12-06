import type { DesktopStatus } from "../types/agui";
import type {
  DiscoveredModel,
  FeishuAuthPollResponse,
  FeishuAuthStartResponse,
  LlmDiscoverResponse,
  MailAccountUpdate,
  SettingsPayload,
  UpdateSettingsRequest,
} from "../types/settings";

export class SettingsApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) throw new SettingsApiError(res.status, text);
    }
  }
  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string"
        ? parsed.error
        : `服务暂不可用（状态码 ${res.status}）`;
    throw new SettingsApiError(res.status, errMsg);
  }
  return parsed as T;
}

export async function fetchSettings(): Promise<SettingsPayload> {
  const res = await fetch("/api/settings");
  return parseJsonOrThrow<SettingsPayload>(res);
}

export async function updateSettings(req: UpdateSettingsRequest): Promise<SettingsPayload> {
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  return parseJsonOrThrow<SettingsPayload>(res);
}

export async function testMailAccount(
  account: MailAccountUpdate,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch("/api/mail/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(account),
  });
  return parseJsonOrThrow<{ ok: boolean; message: string }>(res);
}

export async function startFeishuQrAuth(creds?: {
  appId?: string;
  appSecret?: string;
}): Promise<FeishuAuthStartResponse> {
  const res = await fetch("/api/feishu/auth/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(creds ?? {}),
  });
  return parseJsonOrThrow<FeishuAuthStartResponse>(res);
}

export async function pollFeishuQrAuth(): Promise<FeishuAuthPollResponse> {
  const res = await fetch("/api/feishu/auth/poll", {
    method: "GET",
  });
  return parseJsonOrThrow<FeishuAuthPollResponse>(res);
}

export async function disconnectFeishu(): Promise<{ status: DesktopStatus }> {
  const res = await fetch("/api/feishu/auth/disconnect", {
    method: "POST",
  });
  return parseJsonOrThrow<{ status: DesktopStatus }>(res);
}

export interface DiscoveredApprovalTemplate {
  approvalCode: string;
  approvalName: string;
  recentCount: number;
}

export interface FeishuTemplatesResponse {
  ok: boolean;
  errorCode?: number;
  message?: string;
  grantUrl?: string | null;
  userOpenId?: string;
  templates: DiscoveredApprovalTemplate[];
}

export async function fetchFeishuApprovalTemplates(): Promise<FeishuTemplatesResponse> {
  const res = await fetch("/api/feishu/approvals/templates");
  return parseJsonOrThrow<FeishuTemplatesResponse>(res);
}

export async function importLocalLarkCli(): Promise<{
  ok: boolean;
  source: string;
  settings: SettingsPayload;
}> {
  const res = await fetch("/api/feishu/import-local", { method: "POST" });
  return parseJsonOrThrow<{ ok: boolean; source: string; settings: SettingsPayload }>(res);
}

export async function startFeishuAppRegistration(): Promise<FeishuAuthStartResponse> {
  const res = await fetch("/api/feishu/register/start", { method: "POST" });
  return parseJsonOrThrow<FeishuAuthStartResponse>(res);
}

export async function pollFeishuAppRegistration(): Promise<{
  state: "idle" | "pending" | "slow_down" | "expired" | "registered" | "error";
  message?: string;
  settings?: SettingsPayload;
}> {
  const res = await fetch("/api/feishu/register/poll", { method: "GET" });
  return parseJsonOrThrow(res);
}

export async function discoverLocalLlmGateways(): Promise<LlmDiscoverResponse> {
  const res = await fetch("/api/llm/discover");
  return parseJsonOrThrow<LlmDiscoverResponse>(res);
}

export async function fetchRemoteModels(
  apiBase: string,
  apiKey?: string,
): Promise<DiscoveredModel[]> {
  const res = await fetch("/api/llm/models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiBase, ...(apiKey ? { apiKey } : {}) }),
  });
  const data = await parseJsonOrThrow<{ models: DiscoveredModel[] }>(res);
  return data.models ?? [];
}
