import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./agentBridge";
import { useWorkbenchStore } from "./useWorkbenchStore";

export interface CloudDownloadedPayload {
  invoiceId: string;
  savedPath: string;
  fileName: string;
}

export interface CloudDownloadSession {
  invoiceId: string;
  url: string;
  vendor?: string | undefined;
  isDesktop: boolean;
  status: "open" | "downloaded";
  fileName?: string | undefined;
}

type SessionListener = (session: CloudDownloadSession | null) => void;

let activeSession: CloudDownloadSession | null = null;
const sessionListeners = new Set<SessionListener>();

function emitSession(next: CloudDownloadSession | null): void {
  activeSession = next;
  for (const listener of sessionListeners) {
    listener(next);
  }
}

export function subscribeCloudDownloadSession(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  listener(activeSession);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function getActiveCloudDownloadSession(): CloudDownloadSession | null {
  return activeSession;
}

export function clearCloudDownloadSession(): void {
  emitSession(null);
}

export function markCloudDownloadCompleted(payload: CloudDownloadedPayload): void {
  emitSession({
    invoiceId: payload.invoiceId,
    url: activeSession?.url ?? "",
    vendor: activeSession?.vendor,
    isDesktop: true,
    status: "downloaded",
    fileName: payload.fileName,
  });
}

/**
 * 打开云端发票下载页：
 * - Tauri 桌面端：弹出内置可见下载窗口，并自动拦截下载流落盘；
 * - Web 模式：在新标签页打开链接，下载后可拖回或上传归档。
 */
export async function openCloudInvoiceDownload(
  url: string,
  invoiceId: string,
  vendor?: string,
): Promise<void> {
  const isDesktop = isTauriRuntime();
  emitSession({ invoiceId, url, vendor, isDesktop, status: "open" });
  if (isDesktop) {
    const company = useWorkbenchStore.getState().config?.company;
    await invoke("open_invoice_download_window", {
      url,
      invoiceId,
      buyerName: company?.buyer_name?.trim() || null,
      buyerTaxId: company?.buyer_tax_id?.trim() || null,
    });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** 订阅 Tauri 内置下载窗口完成下载后的回调（非 Tauri 环境为空操作） */
export function subscribeCloudInvoiceDownloaded(
  onDownloaded: (payload: CloudDownloadedPayload) => void,
): () => void {
  if (!isTauriRuntime()) {
    return () => {};
  }
  let unlisten: (() => void) | null = null;
  let disposed = false;
  void listen<CloudDownloadedPayload>("invoice-cloud-downloaded", (event) => {
    if (!disposed && event.payload) {
      onDownloaded(event.payload);
    }
  }).then((fn) => {
    if (disposed) fn();
    else unlisten = fn;
  });
  return () => {
    disposed = true;
    unlisten?.();
  };
}
