import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { Download, ExternalLink, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  APP_VERSION,
  type AppUpdateInfo,
  type UpdateProgress,
  checkForAppUpdate,
  getAutoCheckUpdateEnabled,
  installAppUpdate,
  setAutoCheckUpdateEnabled,
} from "../../lib/updaterApi";

interface Props {
  onNotice: (kind: "success" | "error", text: string) => void;
}

function formatUpdateMessage(
  installing: boolean,
  progress: UpdateProgress | null,
  notes: string | undefined,
): string {
  if (!installing) return notes?.trim() || "点击右侧按钮即可下载并升级。";
  if (progress?.stage === "installing") return "正在安装更新并准备重启…";
  if (progress?.totalBytes && progress.totalBytes > 0) {
    const pct = Math.min(100, Math.round((progress.downloadedBytes / progress.totalBytes) * 100));
    return `正在下载更新包（${pct}%）…`;
  }
  return "正在下载更新包…";
}

function getUpdateActionLabel(installing: boolean, canAutoInstall: boolean): string {
  if (installing) return "更新中…";
  return canAutoInstall ? "立即更新并重启" : "前往 Release 下载";
}

export function AppUpdateSettingsCard({ onNotice }: Props) {
  const [autoCheck, setAutoCheck] = useState<boolean>(() => getAutoCheckUpdateEnabled());
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [result, setResult] = useState<AppUpdateInfo | null>(null);

  const toggleAutoCheck = (next: boolean) => {
    setAutoCheck(next);
    setAutoCheckUpdateEnabled(next);
    onNotice("success", next ? "已开启启动时自动检查更新" : "已关闭启动时自动检查更新");
  };

  const handleCheck = async () => {
    setChecking(true);
    try {
      const info = await checkForAppUpdate();
      setResult(info);
      if (!info.available) {
        onNotice("success", `当前已是最新版本（v${info.currentVersion}）`);
      }
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "检查更新失败，请稍后重试");
    } finally {
      setChecking(false);
    }
  };

  const handleInstall = async () => {
    if (!result) return;
    if (!result.canAutoInstall) {
      window.open(result.releaseUrl ?? "", "_blank", "noopener,noreferrer");
      return;
    }
    setInstalling(true);
    try {
      await installAppUpdate((p) => setProgress(p));
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "更新安装失败");
      setInstalling(false);
    }
  };

  return (
    <Card padding={4} variant="default" elevation="low">
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <VStack gap={0.5}>
            <HStack vAlign="center" gap={2}>
              <Text type="label" weight="semibold">
                应用更新
              </Text>
              <Badge variant="neutral" label={`v${result?.currentVersion ?? APP_VERSION}`} />
            </HStack>
            <Text type="supporting" color="secondary">
              通过 GitHub Release 签名包自动检查与升级桌面端版本
            </Text>
          </VStack>

          <Button
            size="sm"
            variant="secondary"
            isLoading={checking}
            isDisabled={installing}
            label={checking ? "检查中…" : "立即检查更新"}
            icon={<RefreshCw size={13} />}
            onClick={() => void handleCheck()}
          />
        </HStack>

        <Divider />

        <Switch
          label="启动时自动检查更新"
          description="关闭后仅在点击「立即检查更新」时联网检测，启动时不弹窗打扰"
          value={autoCheck}
          onChange={toggleAutoCheck}
        />

        {result?.available && (
          <Card
            padding={3}
            variant="muted"
            elevation="none"
            style={{ borderLeft: "3px solid var(--color-accent)" }}
          >
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <VStack gap={0.5}>
                <HStack vAlign="center" gap={1.5}>
                  <Badge variant="info" label={`v${result.version ?? ""}`} />
                  <Text type="label" weight="semibold">
                    发现新版本
                  </Text>
                </HStack>
                <Text type="supporting" color="secondary" maxLines={2}>
                  {formatUpdateMessage(installing, progress, result.notes)}
                </Text>
              </VStack>
              <Button
                size="sm"
                variant="primary"
                isLoading={installing}
                label={getUpdateActionLabel(installing, result.canAutoInstall)}
                icon={result.canAutoInstall ? <Download size={13} /> : <ExternalLink size={13} />}
                onClick={() => void handleInstall()}
              />
            </HStack>
          </Card>
        )}
      </VStack>
    </Card>
  );
}
