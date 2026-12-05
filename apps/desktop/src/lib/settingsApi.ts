import type { DesktopStatus } from "../types/agui";
import type {
  FeishuAuthPollResponse,
  FeishuAuthStartResponse,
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

export async function startFeishuQrAuth(creds?: {
  appId?: string;
  appSecret?: string;
}): Promise<FeishuAuthStartResponse> {
  const res = await fetch("/api/settings/feishu/auth/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(creds ?? {}),
  });
  return parseJsonOrThrow<FeishuAuthStartResponse>(res);
}

export async function pollFeishuQrAuth(): Promise<FeishuAuthPollResponse> {
  const res = await fetch("/api/settings/feishu/auth/poll", {
    method: "POST",
  });
  return parseJsonOrThrow<FeishuAuthPollResponse>(res);
}

export async function disconnectFeishu(): Promise<{ status: DesktopStatus }> {
  const res = await fetch("/api/settings/feishu/disconnect", {
    method: "POST",
  });
  return parseJsonOrThrow<{ status: DesktopStatus }>(res);
}
