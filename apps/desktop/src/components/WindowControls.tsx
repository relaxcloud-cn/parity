import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isTauriRuntime } from "../lib/agentBridge";

export function isMacOsDesktop(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export async function toggleDesktopMaximize(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().toggleMaximize();
  } catch {
    // Ignore outside Tauri window context
  }
}

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;

    const syncMaximized = () => {
      void win
        .isMaximized()
        .then(setMaximized)
        .catch(() => {});
    };

    syncMaximized();
    void win
      .onResized(syncMaximized)
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  if (!isTauriRuntime() || isMacOsDesktop()) return null;

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };
  const handleToggleMaximize = () => {
    void getCurrentWindow().toggleMaximize();
  };
  const handleClose = () => {
    void getCurrentWindow().close();
  };

  return (
    <div className="ml-1 flex items-center gap-0.5 border-l border-border pl-2">
      <button
        type="button"
        onClick={handleMinimize}
        title="最小化"
        aria-label="最小化"
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-muted hover:text-primary"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={handleToggleMaximize}
        title={maximized ? "还原窗口" : "最大化"}
        aria-label={maximized ? "还原窗口" : "最大化"}
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-muted hover:text-primary"
      >
        {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={handleClose}
        title="关闭"
        aria-label="关闭"
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-red-500 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
