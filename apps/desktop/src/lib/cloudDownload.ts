import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./agentBridge";

export interface CloudDownloadedPayload {
  invoiceId: string;
  savedPath: string;
  fileName: string;
}

/**
 * 打开云端发票下载页：
 * - Tauri 桌面端：弹出内置可见下载窗口，并自动拦截下载流落盘；
 * - Web 模式：在新标签页打开该白名单链接，下载后可一键上传替换。
 */
export async function openCloudInvoiceDownload(url: string, invoiceId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_invoice_download_window", { url, invoiceId });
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
