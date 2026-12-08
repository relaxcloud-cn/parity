import { Button } from "@astryxdesign/core/Button";
import { ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";

export interface SettledBatchStorage {
  threadId: string;
  title: string;
  settledAt: string;
  bytes: number;
  fileCount: number;
}

export interface StorageCleanupTargets {
  cacheBytes: number;
  cacheFiles: number;
  orphanBytes: number;
  orphanFiles: number;
  exportBytes: number;
  exportFiles: number;
  settledBatches: SettledBatchStorage[];
}

export interface StorageCleanupPayload {
  clearCache: boolean;
  clearOrphans: boolean;
  clearExports: boolean;
  settledBatchIds: string[];
}

export function formatStorageBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function StorageCleanupPanel({
  targets,
  running,
  onConfirm,
  onClose,
}: {
  targets: StorageCleanupTargets;
  running: boolean;
  onConfirm: (payload: StorageCleanupPayload) => void;
  onClose: () => void;
}) {
  const [clearCache, setClearCache] = useState(targets.cacheBytes > 0);
  const [clearOrphans, setClearOrphans] = useState(targets.orphanBytes > 0);
  const [clearExports, setClearExports] = useState(false);
  const [selectedBatches, setSelectedBatches] = useState<Set<string>>(new Set());

  const toggleBatch = (tid: string) => {
    setSelectedBatches((prev) => {
      const next = new Set(prev);
      if (next.has(tid)) next.delete(tid);
      else next.add(tid);
      return next;
    });
  };

  const estimatedBytes =
    (clearCache ? targets.cacheBytes : 0) +
    (clearOrphans ? targets.orphanBytes : 0) +
    (clearExports ? targets.exportBytes : 0) +
    targets.settledBatches
      .filter((b) => selectedBatches.has(b.threadId))
      .reduce((sum, b) => sum + b.bytes, 0);

  const hasSelection =
    (clearCache && targets.cacheBytes > 0) ||
    (clearOrphans && targets.orphanBytes > 0) ||
    (clearExports && targets.exportBytes > 0) ||
    selectedBatches.size > 0;

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12.5px] font-semibold text-primary">选择要清理的存储项</div>
        <span className="inline-flex items-center gap-1 text-[11px] text-secondary">
          <ShieldCheck className="h-3.5 w-3.5 text-success" />
          待报销票夹、未结清批次原件与台账防重底库已自动保护
        </span>
      </div>

      <div className="mt-3 space-y-2">
        <CleanupRow
          checked={clearCache}
          disabled={targets.cacheBytes === 0}
          onChange={setClearCache}
          title="预览渲染缓存与临时产物"
          desc="PDF 预览图与临时大文本缓存，删后按需自动重建，零风险"
          bytes={targets.cacheBytes}
          files={targets.cacheFiles}
        />
        <CleanupRow
          checked={clearOrphans}
          disabled={targets.orphanBytes === 0}
          onChange={setClearOrphans}
          title="未被引用的孤儿附件"
          desc="已从票夹删除或从未入账的闲置本地文件，删后无任何业务影响"
          bytes={targets.orphanBytes}
          files={targets.orphanFiles}
        />
        <CleanupRow
          checked={clearExports}
          disabled={targets.exportBytes === 0}
          onChange={setClearExports}
          title="历史导出贴票单与归档包"
          desc="output 目录下的打印包 / Excel / ZIP，随时可在批次内重新导出"
          bytes={targets.exportBytes}
          files={targets.exportFiles}
        />

        {targets.settledBatches.length > 0 && (
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="text-[12px] font-medium text-primary">
              已结清（确认到账）批次的本地原件
            </div>
            <div className="mt-0.5 text-[11px] text-secondary">
              仅删除本地 PDF/图片以释放空间，完整保留台账金额、发票号与跨期防重指纹。
            </div>
            <div className="mt-2 space-y-1.5">
              {targets.settledBatches.map((b) => (
                <label
                  key={b.threadId}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-[12px] hover:bg-muted/60"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedBatches.has(b.threadId)}
                      onChange={() => toggleBatch(b.threadId)}
                      className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                    />
                    <span className="font-medium text-primary">{b.title}</span>
                    <span className="text-[11px] text-secondary">已结清 · {b.settledAt}</span>
                  </span>
                  <span className="tabular-nums text-[11.5px] text-secondary">
                    {formatStorageBytes(b.bytes)}（{b.fileCount} 文件）
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <span className="tabular-nums text-[12px] text-secondary">
          预计释放：
          <strong className="text-primary">{formatStorageBytes(estimatedBytes)}</strong>
        </span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" label="收起" onClick={onClose} />
          <Button
            size="sm"
            variant={selectedBatches.size > 0 ? "destructive" : "primary"}
            icon={<Trash2 size={13} />}
            isLoading={running}
            isDisabled={!hasSelection}
            label={running ? "正在清理…" : "确认清理所选项"}
            onClick={() =>
              onConfirm({
                clearCache: clearCache && targets.cacheBytes > 0,
                clearOrphans: clearOrphans && targets.orphanBytes > 0,
                clearExports: clearExports && targets.exportBytes > 0,
                settledBatchIds: [...selectedBatches],
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

function CleanupRow({
  checked,
  disabled,
  onChange,
  title,
  desc,
  bytes,
  files,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (val: boolean) => void;
  title: string;
  desc: string;
  bytes: number;
  files: number;
}) {
  return (
    <label
      className={`flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 ${
        disabled ? "opacity-55" : "cursor-pointer hover:bg-muted/40"
      }`}
    >
      <span className="flex items-start gap-2.5">
        <input
          type="checkbox"
          checked={checked && !disabled}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 accent-[var(--color-accent)]"
        />
        <span>
          <span className="block text-[12px] font-medium text-primary">{title}</span>
          <span className="block text-[11px] text-secondary">{desc}</span>
        </span>
      </span>
      <span className="tabular-nums shrink-0 text-[11.5px] font-medium text-secondary">
        {formatStorageBytes(bytes)} · {files} 文件
      </span>
    </label>
  );
}
