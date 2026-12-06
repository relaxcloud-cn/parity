import { FolderInput, Loader2, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

export function SourcesActionBar() {
  const { desktopStatus, running, startPrompt } = useWorkbenchStore(
    useShallow((s) => ({
      desktopStatus: s.desktopStatus,
      running: s.running,
      startPrompt: s.startPrompt,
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
    <div className="flex items-center gap-1.5 border-b border-black/[0.05] px-3.5 py-2">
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
        disabled={uploading || running}
        onClick={() => fileInputRef.current?.click()}
        className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#0071e3] py-1.5 text-[11.5px] font-medium text-white shadow-[0_1px_2px_rgba(0,113,227,0.28)] hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
      >
        {uploading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <FolderInput className="h-3.5 w-3.5" />
        )}
        {uploading ? "上传中…" : "导入本地票据"}
      </button>

      {desktopStatus?.hasFeishuMail && (
        <button
          type="button"
          disabled={running}
          onClick={() => void startPrompt("同步近 30 日企业邮箱中的发票并执行重复报销核验与归类")}
          className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.08] bg-white py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98] disabled:opacity-45"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#6e6e73]" />
          同步邮箱
        </button>
      )}
    </div>
  );
}
