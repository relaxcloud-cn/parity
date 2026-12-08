import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { FolderInput, Inbox, RefreshCw } from "lucide-react";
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
    <HStack gap={2} vAlign="center">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={UPLOAD_ACCEPT}
        onChange={(e) => void handleFilesSelected(e.target.files)}
        style={{ display: "none" }}
      />
      <Button
        variant="primary"
        size="sm"
        width="100%"
        isLoading={uploading}
        isDisabled={running}
        icon={<FolderInput size={14} />}
        label={uploading ? "上传中…" : "导入本地票据"}
        onClick={() => fileInputRef.current?.click()}
      />
      {desktopStatus?.hasFeishuMail && (
        <Button
          variant="secondary"
          size="sm"
          width="100%"
          isDisabled={running}
          icon={<RefreshCw size={14} />}
          label="同步邮箱"
          onClick={() => void startPrompt("同步近 30 日企业邮箱中的发票并执行重复报销核验与归类")}
        />
      )}
      {inboxCount > 0 && (
        <Button
          variant="secondary"
          size="sm"
          icon={<Inbox size={14} />}
          label={`票夹 (${inboxCount})`}
          onClick={() => setActiveNav("inbox")}
        />
      )}
    </HStack>
  );
}
