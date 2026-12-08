import { Button } from "@astryxdesign/core/Button";
import {
  Database,
  FileArchive,
  FolderOpen,
  HardDrive,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  StorageCleanupPanel,
  type StorageCleanupPayload,
  type StorageCleanupTargets,
  formatStorageBytes,
} from "./StorageCleanupPanel";

interface StorageBucket {
  id: string;
  label: string;
  description: string;
  bytes: number;
  fileCount: number;
  clearable: boolean;
}

interface StorageOverview {
  totalBytes: number;
  clearableBytes: number;
  buckets: StorageBucket[];
  cleanupTargets: StorageCleanupTargets;
}

const BUCKET_META: Record<string, { bar: string; icon: typeof HardDrive }> = {
  originals: { bar: "bg-accent", icon: FolderOpen },
  database: { bar: "bg-[#4f46e5]", icon: Database },
  exports: { bar: "bg-success", icon: FileArchive },
  cache: { bar: "bg-warning", icon: Trash2 },
};

export function StorageUsageCard() {
  const [data, setData] = useState<StorageOverview | null>(null);
  const [openCleanup, setOpenCleanup] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [freedNotice, setFreedNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/storage");
      if (!res.ok) return;
      setData((await res.json()) as StorageOverview);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCleanup = async (payload: StorageCleanupPayload) => {
    if (cleaning) return;
    setCleaning(true);
    setFreedNotice(null);
    try {
      const res = await fetch("/api/storage/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return;
      const out = (await res.json()) as {
        freedBytes: number;
        deletedFiles: number;
        storage: StorageOverview;
      };
      setData(out.storage);
      setOpenCleanup(false);
      setFreedNotice(
        `已清理 ${out.deletedFiles} 个文件，释放 ${formatStorageBytes(out.freedBytes)}`,
      );
      window.setTimeout(() => setFreedNotice(null), 4000);
    } finally {
      setCleaning(false);
    }
  };

  const total = data?.totalBytes ?? 0;
  const clearable = data?.clearableBytes ?? 0;

  return (
    <section className="shrink-0 rounded-[20px] border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-muted text-accent">
            <HardDrive className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[13.5px] font-semibold text-primary">本地存储空间占用</div>
            <div className="tabular-nums text-[11.5px] text-secondary">
              当前共占用 {formatStorageBytes(total)}
              {clearable > 0
                ? ` · 其中可安全清理 ${formatStorageBytes(clearable)}`
                : " · 无多余缓存"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {freedNotice && (
            <span className="text-[11.5px] font-medium text-success">{freedNotice}</span>
          )}
          <Button
            size="sm"
            variant={openCleanup ? "primary" : "secondary"}
            icon={<SlidersHorizontal size={13} />}
            label={openCleanup ? "收起清理选项" : "选择清理"}
            onClick={() => setOpenCleanup((v) => !v)}
          />
        </div>
      </div>

      {total > 0 && data && (
        <div className="mt-3.5 flex h-2 w-full overflow-hidden rounded-full bg-muted">
          {data.buckets.map((b) => {
            if (b.bytes === 0) return null;
            const pct = Math.max((b.bytes / total) * 100, 1.5);
            const meta = BUCKET_META[b.id] ?? { bar: "bg-secondary", icon: HardDrive };
            return (
              <div
                key={b.id}
                style={{ width: `${pct}%` }}
                title={`${b.label}：${formatStorageBytes(b.bytes)}`}
                className={`h-full ${meta.bar}`}
              />
            );
          })}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {(data?.buckets ?? []).map((b) => {
          const meta = BUCKET_META[b.id] ?? { bar: "bg-secondary", icon: HardDrive };
          const Icon = meta.icon;
          return (
            <div key={b.id} className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-secondary">
                <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                  <span className={`h-2 w-2 rounded-full ${meta.bar}`} />
                  {b.label}
                </span>
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </div>
              <div className="tabular-nums mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-[16px] font-semibold text-primary">
                  {formatStorageBytes(b.bytes)}
                </span>
                <span className="text-[11px] text-secondary">{b.fileCount} 个文件</span>
              </div>
              <div className="mt-1 truncate text-[10.5px] text-secondary" title={b.description}>
                {b.description}
              </div>
            </div>
          );
        })}
      </div>

      {openCleanup && data?.cleanupTargets && (
        <StorageCleanupPanel
          targets={data.cleanupTargets}
          running={cleaning}
          onConfirm={(payload) => void handleCleanup(payload)}
          onClose={() => setOpenCleanup(false)}
        />
      )}
    </section>
  );
}
