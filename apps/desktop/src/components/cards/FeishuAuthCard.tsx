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
    <div className="rounded-[18px] border border-[#ff9500]/25 bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#ff9500]/12 text-[#b25000]">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
                {card.title}
              </h4>
              {errorCode && (
                <span className="apple-num rounded-full bg-[#ff9500]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#b25000]">
                  错误码 {errorCode}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#6e6e73]">
              {notConnected
                ? `使用手机飞书扫码完成授权后，助手将自动${scopeLabel}，无需重新发送指令。`
                : `飞书访问令牌已失效或权限不足，扫码重新授权后将自动继续${scopeLabel}。`}
            </p>
          </div>
        </div>
      </div>

      {loadingQr && !qrSession && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#f5f9ff] px-3.5 py-2.5 text-[12px] text-[#0071e3]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>正在生成飞书扫码授权二维码…</span>
        </div>
      )}

      {authError && (
        <div className="mt-3 rounded-xl border border-[#ff3b30]/20 bg-[#fff5f5] px-3 py-2 text-[11.5px] text-[#b42318]">
          {authError}
        </div>
      )}

      {showCreds && (
        <div className="mt-3 space-y-2.5 rounded-xl border border-black/[0.07] bg-[#f5f5f7]/60 p-3 text-[12px]">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="飞书 App ID（cli_xxx）"
              className="rounded-lg border border-black/[0.09] bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-[#0071e3]"
            />
            <input
              type="password"
              value={appSecret}
              onChange={(e) => setAppSecret(e.target.value)}
              placeholder="飞书 App Secret"
              className="rounded-lg border border-black/[0.09] bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-[#0071e3]"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={loadingQr || !appId.trim() || !appSecret.trim()}
              onClick={() => void beginQr({ appId: appId.trim(), appSecret: appSecret.trim() })}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-45"
            >
              <QrCode className="h-3.5 w-3.5" />
              保存凭证并生成二维码
            </button>
          </div>
        </div>
      )}

      {qrSession && (
        <FeishuQrPanel
          session={qrSession}
          onAuthorized={handleAuthorized}
          onRetry={() => void beginQr()}
          onCancel={() => setQrSession(null)}
        />
      )}

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.05] pt-3">
        <div className="flex items-center gap-2">
          {!qrSession && !loadingQr && (
            <button
              type="button"
              onClick={() => void beginQr()}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed]"
            >
              <QrCode className="h-3.5 w-3.5" />
              扫码授权飞书
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveNav("settings")}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <Settings className="h-3 w-3" />
            前往偏好设置
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            onAction(
              {
                card_id: card.card_id,
                action: "skip_feishu_auth",
                payload: { failedTool },
              },
              "已改为本地上传票据",
            )
          }
          className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.09] bg-[#f5f5f7] px-3 py-1.5 text-[11.5px] font-medium text-[#424245] hover:bg-black/[0.07]"
        >
          <Upload className="h-3 w-3" />
          暂不授权，改用本地上传
        </button>
      </div>
    </div>
  );
}
