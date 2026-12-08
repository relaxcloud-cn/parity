import { HStack } from "@astryxdesign/core/Stack";
import { Inbox, Loader2, Plus, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

export function SourcesActionBar() {
  const { desktopStatus, running, startPrompt, inboxCount, setActiveNav } = useWorkbenchStore(
    useShallow((s) => ({
      desktopStatus: s.desktopStatus,
      running: s.running,
      startPrompt: s.startPrompt,
      inboxCount: s.inboxCount,
      setActiveNav: s.setActiveNav,
    })),
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (uploaded.length > 0) {
        void startPrompt("请解析刚刚上传的本地票据/图片并完成核验与防重入账", uploaded);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <HStack gap={1} vAlign="center">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={UPLOAD_ACCEPT}
        onChange={(e) => void handleFilesSelected(e.target.files)}
        className="hidden"
      />
      <button
        type="button"
        disabled={running || uploading}
        onClick={() => fileInputRef.current?.click()}
        title="导入本地票据 PDF / OFD / 图片"
        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
      >
        {uploading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
        ) : (
          <Plus className="h-3.5 w-3.5" />
        )}
        <span>{uploading ? "上传中" : "导入"}</span>
      </button>
      {Boolean(desktopStatus?.hasMailSource ?? desktopStatus?.hasFeishuMail) && (
        <button
          type="button"
          disabled={running}
          onClick={() => void startPrompt("同步近 30 日收票邮箱中的发票并执行重复报销核验与归类")}
          title="同步近 30 日邮箱发票"
          aria-label="同步邮箱"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      )}
      {inboxCount > 0 && (
        <button
          type="button"
          onClick={() => setActiveNav("inbox")}
          title={`前往待报销票夹（${inboxCount} 份）`}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          <Inbox className="h-3.5 w-3.5" />
          <span className="tabular-nums">{inboxCount}</span>
        </button>
      )}
    </HStack>
  );
}
