import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import {
  ClipboardPaste,
  FolderInput,
  Inbox,
  Loader2,
  Mail,
  Paperclip,
  SendHorizontal,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import type { RefObject } from "react";
import { UPLOAD_ACCEPT } from "../../lib/uploadApi";
import type { InvoiceRole, UploadedAttachment } from "../../types/agui";

function tabLabel(base: string, count: number): string {
  return count > 0 ? `${base} ${count}` : base;
}

export function InboxRoleFilterBar({
  value,
  counts,
  onChange,
}: {
  value: InvoiceRole;
  counts: Record<InvoiceRole, number>;
  onChange: (role: InvoiceRole) => void;
}) {
  return (
    <div className="px-4 py-2">
      <SegmentedControl
        label="票据类型"
        size="sm"
        layout="fill"
        value={value}
        onChange={(val) => onChange(val as InvoiceRole)}
      >
        <SegmentedControlItem value="normal" label={tabLabel("正常发票", counts.normal)} />
        <SegmentedControlItem value="substitute" label={tabLabel("替票", counts.substitute)} />
        <SegmentedControlItem
          value="uninvoiced_expense"
          label={tabLabel("待补票", counts.uninvoiced_expense)}
        />
      </SegmentedControl>
    </div>
  );
}

const ROLE_EMPTY_TITLE: Record<InvoiceRole, string> = {
  normal: "暂无正常发票",
  substitute: "暂无替票",
  uninvoiced_expense: "暂无待补票",
};

export function InboxRoleEmptyState({ role }: { role: InvoiceRole }) {
  return (
    <EmptyState
      isCompact
      title={ROLE_EMPTY_TITLE[role]}
      description="右键任意票据可快速切换票据类型，或直接拖入新票。"
    />
  );
}

export function InboxTopHeader({
  activeCount,
  totalCount,
  hasMail,
  running,
  fileInputRef,
  onSyncMail,
  onAuditInbox,
  onFilesSelected,
}: {
  activeCount: number;
  totalCount: number;
  hasMail: boolean;
  running: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onSyncMail: () => void;
  onAuditInbox: () => void;
  onFilesSelected: (files: FileList) => void;
}) {
  return (
    <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={3} wrap="wrap" gap={2}>
      <HStack vAlign="center" gap={2}>
        <Inbox size={16} className="text-accent" />
        <Text type="label" weight="semibold">
          待报销票夹
        </Text>
        <Badge variant="neutral" label={`${activeCount} 份`} />
      </HStack>

      <HStack vAlign="center" gap={2} wrap="wrap">
        {hasMail && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={running}
            icon={<Mail size={14} />}
            label="拉取邮箱"
            onClick={onSyncMail}
          />
        )}
        {totalCount > 0 && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={running}
            icon={<Sparkles size={14} />}
            label="整理查重"
            onClick={onAuditInbox}
          />
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          onChange={(e) => {
            if (e.target.files) onFilesSelected(e.target.files);
            if (fileInputRef.current) fileInputRef.current.value = "";
          }}
          className="hidden"
        />
        <Button
          size="sm"
          variant="primary"
          isDisabled={running}
          icon={<FolderInput size={14} />}
          label="存入票据"
          onClick={() => fileInputRef.current?.click()}
        />
      </HStack>
    </HStack>
  );
}

export function InboxNoteBar({
  value,
  pendingFiles,
  uploading,
  running,
  inputRef,
  onChange,
  onRemoveFile,
  onSubmit,
}: {
  value: string;
  pendingFiles: UploadedAttachment[];
  uploading: boolean;
  running: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (val: string) => void;
  onRemoveFile: (path: string) => void;
  onSubmit: () => void;
}) {
  const canSubmit = !uploading && (pendingFiles.length > 0 || Boolean(value.trim()));
  const showHints = !canSubmit && pendingFiles.length === 0;
  const actionLabel = running ? "加入队列" : pendingFiles.length > 0 ? "解析入夹" : "执行";
  const placeholder =
    pendingFiles.length > 0
      ? running
        ? "附一句说明（可选），回车加入解析队列…"
        : "附一句说明（可选），回车解析入夹…"
      : "附注说明或直接指令…";

  return (
    <div className="px-4 pb-2">
      <div className="rounded-xl border border-border bg-muted/50 px-3 py-2 focus-within:border-accent focus-within:bg-card">
        {pendingFiles.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {pendingFiles.map((file) => (
              <span
                key={file.path}
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] text-primary"
              >
                <Paperclip className="h-3 w-3 shrink-0 text-accent" />
                <span className="truncate">{file.filename}</span>
                <button
                  type="button"
                  onClick={() => onRemoveFile(file.path)}
                  className="shrink-0 text-secondary hover:text-primary"
                  aria-label={`移除 ${file.filename}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && canSubmit) {
                e.preventDefault();
                onSubmit();
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent text-[12px] text-primary outline-none placeholder:text-secondary"
          />
          {showHints && (
            <div className="hidden shrink-0 items-center gap-2 text-[11px] text-secondary/75 sm:flex">
              <span className="inline-flex items-center gap-1">
                <UploadCloud className="h-3 w-3" />
                拖放
              </span>
              <span className="inline-flex items-center gap-1">
                <ClipboardPaste className="h-3 w-3" />
                <kbd className="rounded border border-border bg-card px-1 py-0.2 text-[10px] font-sans">
                  ⌘V
                </kbd>
              </span>
            </div>
          )}
          {canSubmit && (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={onSubmit}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-bg px-2.5 py-0.5 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-45"
            >
              <SendHorizontal className="h-3 w-3" />
              {actionLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function InboxEmptyDropZone({
  hasMail,
  disabled,
  onPickFiles,
  onSyncMail,
}: {
  hasMail: boolean;
  disabled: boolean;
  onPickFiles: () => void;
  onSyncMail: () => void;
}) {
  return (
    <div className="flex h-full min-h-[260px] items-center justify-center p-4">
      <div className="flex w-full max-w-[440px] flex-col items-center rounded-2xl border border-dashed border-border bg-muted/25 px-6 py-10 text-center">
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-muted text-accent">
            <UploadCloud className="h-5 w-5" />
          </span>
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-secondary">
            <ClipboardPaste className="h-4 w-4" />
          </span>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={onPickFiles}
          className="mt-4 text-[14px] font-semibold text-primary hover:text-accent disabled:opacity-50"
        >
          拖入或粘贴票据
        </button>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] text-secondary">
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1">
            <UploadCloud className="h-3 w-3" />
            PDF / OFD / 图片
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1">
            <ClipboardPaste className="h-3 w-3" />
            ⌘V / Ctrl+V
          </span>
          {hasMail && (
            <button
              type="button"
              disabled={disabled}
              onClick={onSyncMail}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-primary transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            >
              <Mail className="h-3 w-3" />
              拉取邮箱
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
