import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Download, ExternalLink, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isTauriRuntime } from "../lib/agentBridge";
import {
  type AppUpdateInfo,
  type UpdateProgress,
  checkForAppUpdate,
  formatUpdateSummary,
  getAutoCheckUpdateEnabled,
  installAppUpdate,
} from "../lib/updaterApi";

function formatProgressText(
  installing: boolean,
  progress: UpdateProgress | null,
  fallback: string,
): string {
  if (!installing) return fallback;
  if (progress?.stage === "installing") return "正在安装更新并准备重启…";
  if (progress?.totalBytes && progress.totalBytes > 0) {
    const pct = Math.min(100, Math.round((progress.downloadedBytes / progress.totalBytes) * 100));
    return `正在下载更新包（${pct}%）…`;
  }
  return "正在下载更新包…";
}

function getInstallButtonLabel(installing: boolean, canAutoInstall: boolean): string {
  if (installing) return "更新中…";
  return canAutoInstall ? "立即更新并重启" : "前往 Release 下载";
}

function getInstallButtonIcon(installing: boolean, canAutoInstall: boolean) {
  if (installing) return <RefreshCw size={13} />;
  return canAutoInstall ? <Download size={13} /> : <ExternalLink size={13} />;
}

export function UpdateBanner() {
  const [update, setUpdate] = useState<AppUpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime() || !getAutoCheckUpdateEnabled()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate()
        .then((info) => {
          if (!cancelled && info.available) {
            setUpdate(info);
          }
        })
        .catch(() => {
          // 离线或尚未发布 Release 时静默忽略，不打扰用户
        });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!update || !update.available || dismissed) return null;

  const handleInstall = async () => {
    if (!update.canAutoInstall) {
      window.open(update.releaseUrl ?? "", "_blank", "noopener,noreferrer");
      return;
    }
    setInstalling(true);
    setError(null);
    try {
      await installAppUpdate((p) => setProgress(p));
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新安装失败，请前往 Release 手动下载");
      setInstalling(false);
    }
  };

  return (
    <div className="no-print fixed right-4 bottom-4 z-50 w-80">
      <Card
        padding={3}
        variant="default"
        elevation="high"
        style={{ borderLeft: "3px solid var(--color-accent)" }}
      >
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="center" gap={2}>
            <HStack vAlign="center" gap={1.5}>
              <Badge variant="info" label={`v${update.version ?? ""}`} />
              <Text type="label" weight="semibold">
                发现新版本
              </Text>
            </HStack>
            {!installing && (
              <IconButton
                size="sm"
                variant="ghost"
                label="稍后提醒"
                icon={<X size={14} />}
                onClick={() => setDismissed(true)}
              />
            )}
          </HStack>

          <p className="line-clamp-2 text-[12px] leading-relaxed text-secondary">
            {formatProgressText(
              installing,
              progress,
              formatUpdateSummary(update.notes) ||
                `当前版本 v${update.currentVersion}，点击即可自动更新并重启。`,
            )}
          </p>

          {error && (
            <Text type="supporting" color="secondary">
              {error}
            </Text>
          )}

          <HStack hAlign="end" gap={1.5}>
            <Button
              size="sm"
              variant="primary"
              isLoading={installing}
              label={getInstallButtonLabel(installing, update.canAutoInstall)}
              icon={getInstallButtonIcon(installing, update.canAutoInstall)}
              onClick={() => void handleInstall()}
            />
          </HStack>
        </VStack>
      </Card>
    </div>
  );
}
