import { Channel, invoke } from "@tauri-apps/api/core";
import pkg from "../../package.json";
import { isTauriRuntime } from "./agentBridge";

const GITHUB_RELEASES_API = "https://api.github.com/repos/relaxcloud-cn/parity/releases/latest";
const GITHUB_RELEASES_URL = "https://github.com/relaxcloud-cn/parity/releases/latest";
export const APP_VERSION: string = pkg.version;
const AUTO_UPDATE_STORAGE_KEY = "parity_auto_check_update";

/** 将 GitHub Release 原始 Markdown 清洗为面向已安装用户的简洁更新摘要 */
export function formatUpdateSummary(raw?: string): string {
  if (!raw?.trim()) return "";
  const beforeInstallGuide = raw.split(/\n###?\s*macOS\s*首次安装说明/i)[0] ?? raw;
  const cleaned = beforeInstallGuide
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/^\s*[-+]\s+/gm, "· ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
}

export function getAutoCheckUpdateEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function setAutoCheckUpdateEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export interface AppUpdateInfo {
  currentVersion: string;
  available: boolean;
  version?: string;
  notes?: string;
  pubDate?: string;
  releaseUrl?: string;
  canAutoInstall: boolean;
}

export interface UpdateProgress {
  stage: "downloading" | "installing";
  downloadedBytes: number;
  totalBytes?: number;
}

function compareSemver(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, "")
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = b
    .replace(/^v/i, "")
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

/**
 * 检查 GitHub Release 是否有新版本：
 * - Tauri 桌面端：调用原生 `tauri-plugin-updater` 校验签名与 `latest.json`；
 * - Web 浏览器模式：回退查询 GitHub Releases API 给出下载跳转。
 */
export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  if (isTauriRuntime()) {
    const dto = await invoke<{
      currentVersion: string;
      available: boolean;
      version?: string;
      notes?: string;
      pubDate?: string;
    }>("check_app_update");
    return {
      ...dto,
      releaseUrl: GITHUB_RELEASES_URL,
      canAutoInstall: true,
    };
  }

  const resp = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resp.ok) {
    return { currentVersion: APP_VERSION, available: false, canAutoInstall: false };
  }
  const data = (await resp.json()) as {
    tag_name?: string;
    body?: string;
    published_at?: string;
    html_url?: string;
  };
  const remoteVer = (data.tag_name ?? "").replace(/^v/i, "");
  const available = Boolean(remoteVer) && compareSemver(remoteVer, APP_VERSION) > 0;
  return {
    currentVersion: APP_VERSION,
    available,
    ...(remoteVer ? { version: remoteVer } : {}),
    ...(data.body ? { notes: data.body } : {}),
    ...(data.published_at ? { pubDate: data.published_at } : {}),
    releaseUrl: data.html_url ?? GITHUB_RELEASES_URL,
    canAutoInstall: false,
  };
}

/** Tauri 桌面端下载安装更新并自动重启 */
export async function installAppUpdate(
  onProgress?: (progress: UpdateProgress) => void,
): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(GITHUB_RELEASES_URL, "_blank", "noopener,noreferrer");
    return;
  }
  const channel = new Channel<UpdateProgress>();
  channel.onmessage = (evt) => onProgress?.(evt);
  await invoke("install_app_update", { onProgress: channel });
}
