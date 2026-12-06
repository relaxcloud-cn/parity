import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { AlertTriangle, Loader2, QrCode, Settings, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { startFeishuQrAuth } from "../../lib/settingsApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction, DesktopStatus } from "../../types/agui";
import type { FeishuAuthStartResponse } from "../../types/settings";
import { FeishuQrPanel } from "../settings/FeishuQrPanel";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function FeishuAuthCard({ card, onAction }: Props) {
  const { setDesktopStatus, setActiveNav } = useWorkbenchStore();
  const payload = card.payload;
  const failedTool = typeof payload.failedTool === "string" ? payload.failedTool : "mail_search";
  const scopeLabel =
    typeof payload.scopeLabel === "string" ? payload.scopeLabel : "同步企业邮箱发票";
  const errorCode = typeof payload.errorCode === "string" ? payload.errorCode : null;
  const notConnected = payload.notConnected === true;

  const [qrSession, setQrSession] = useState<FeishuAuthStartResponse | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showCreds, setShowCreds] = useState(false);
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");

  const beginQr = useCallback(async (creds?: { appId?: string; appSecret?: string }) => {
    setLoadingQr(true);
    setAuthError(null);
    try {
      const session = await startFeishuQrAuth(creds);
      setQrSession(session);
      setShowCreds(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "启动飞书扫码授权失败";
      setAuthError(msg);
      if (msg.includes("App ID") || msg.includes("凭证") || msg.includes("APP_ID")) {
        setShowCreds(true);
      }
    } finally {
      setLoadingQr(false);
    }
  }, []);

  useEffect(() => {
    void beginQr();
  }, [beginQr]);

  const handleAuthorized = (status: DesktopStatus) => {
    setDesktopStatus(status);
    setQrSession(null);
    onAction(
      {
        card_id: card.card_id,
        action: "feishu_authorized",
        payload: { authorized: true, failedTool },
      },
      "飞书授权成功 · 继续同步",
    );
  };

  return (
    <Card
      padding={4}
      variant="default"
      elevation="low"
      style={{ borderLeft: "3px solid var(--color-warning)" }}
    >
      <VStack gap={3}>
        <HStack align="start" gap={2}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <VStack gap={1}>
            <HStack align="center" gap={2} wrap="wrap">
              <Text size="sm" weight="semibold">
                {card.title}
              </Text>
              {errorCode && <Badge variant="warning" label={`错误码 ${errorCode}`} />}
            </HStack>
            <Text size="xsm" color="secondary">
              {notConnected
                ? `使用手机飞书扫码完成授权后，助手将自动${scopeLabel}，无需重新发送指令。`
                : `飞书访问令牌已失效或权限不足，扫码重新授权后将自动继续${scopeLabel}。`}
            </Text>
          </VStack>
        </HStack>

        {loadingQr && !qrSession && (
          <Card padding={3} variant="muted">
            <HStack align="center" gap={2}>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              <Text size="xsm" color="accent">
                正在生成飞书扫码授权二维码…
              </Text>
            </HStack>
          </Card>
        )}

        {authError && (
          <div className="rounded-lg border border-error bg-error-muted px-3 py-2 text-error">
            <Text size="xsm" color="inherit">
              {authError}
            </Text>
          </div>
        )}

        {showCreds && (
          <Card padding={3} variant="default">
            <VStack gap={2}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <TextInput
                  label="飞书 App ID"
                  isLabelHidden
                  size="sm"
                  value={appId}
                  onChange={setAppId}
                  placeholder="飞书 App ID（cli_xxx）"
                />
                <TextInput
                  label="飞书 App Secret"
                  isLabelHidden
                  type="password"
                  size="sm"
                  value={appSecret}
                  onChange={setAppSecret}
                  placeholder="飞书 App Secret"
                />
              </div>
              <HStack justify="end">
                <Button
                  variant="primary"
                  size="sm"
                  label="保存凭证并生成二维码"
                  isDisabled={loadingQr || !appId.trim() || !appSecret.trim()}
                  icon={<QrCode className="h-3.5 w-3.5" />}
                  onClick={() => void beginQr({ appId: appId.trim(), appSecret: appSecret.trim() })}
                />
              </HStack>
            </VStack>
          </Card>
        )}

        {qrSession && (
          <FeishuQrPanel
            session={qrSession}
            onAuthorized={handleAuthorized}
            onRetry={() => void beginQr()}
            onCancel={() => setQrSession(null)}
          />
        )}

        <Divider />

        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <HStack align="center" gap={2}>
            {!qrSession && !loadingQr && (
              <Button
                variant="primary"
                size="sm"
                label="扫码授权飞书"
                icon={<QrCode className="h-3.5 w-3.5" />}
                onClick={() => void beginQr()}
              />
            )}
            <Button
              variant="ghost"
              size="sm"
              label="前往偏好设置"
              icon={<Settings className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav("settings")}
            />
          </HStack>
          <Button
            variant="secondary"
            size="sm"
            label="暂不授权，改用本地上传"
            icon={<Upload className="h-3.5 w-3.5" />}
            onClick={() =>
              onAction(
                { card_id: card.card_id, action: "skip_feishu_auth", payload: { failedTool } },
                "已改为本地上传票据",
              )
            }
          />
        </HStack>
      </VStack>
    </Card>
  );
}
