import { ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pollFeishuQrAuth } from "../../lib/settingsApi";
import type { DesktopStatus } from "../../types/agui";
import type { FeishuAuthPollResponse, FeishuAuthStartResponse } from "../../types/settings";

interface FeishuQrPanelProps {
  session: FeishuAuthStartResponse;
  onAuthorized: (status: DesktopStatus) => void;
  onRetry: () => void;
  onCancel: () => void;
}

type PollAction = "continue" | "slow_down" | "stop";

function handlePollResult(
  res: FeishuAuthPollResponse,
  callbacks: {
    onAuthorized: (status: DesktopStatus) => void;
    onExpired: () => void;
    onError: (msg: string) => void;
  },
): PollAction {
  if (res.state === "authorized" && res.status) {
    callbacks.onAuthorized(res.status);
    return "stop";
  }
  if (res.state === "expired") {
    callbacks.onExpired();
    return "stop";
  }
  if (res.state === "error") {
    callbacks.onError(res.message ?? "飞书授权未完成，请重试");
    return "stop";
  }
  return res.state === "slow_down" ? "slow_down" : "continue";
}

async function runPollStep(callbacks: {
  isCancelled: () => boolean;
  onAuthorized: (status: DesktopStatus) => void;
  onExpired: () => void;
  onError: (msg: string) => void;
}): Promise<PollAction> {
  try {
    const res = await pollFeishuQrAuth();
    if (callbacks.isCancelled()) return "stop";
    return handlePollResult(res, callbacks);
  } catch (err) {
    if (!callbacks.isCancelled()) {
      callbacks.onError(err instanceof Error ? err.message : "轮询授权状态失败");
    }
    return "stop";
  }
}

export function FeishuQrPanel({ session, onAuthorized, onRetry, onCancel }: FeishuQrPanelProps) {
  const [remaining, setRemaining] = useState(session.expiresIn);
  const [pollError, setPollError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const intervalMsRef = useRef(Math.max(session.interval, 3) * 1000);
  const onAuthorizedRef = useRef(onAuthorized);
  onAuthorizedRef.current = onAuthorized;

  useEffect(() => {
    setRemaining(session.expiresIn);
    setPollError(null);
    setExpired(false);
    intervalMsRef.current = Math.max(session.interval, 3) * 1000;
  }, [session.expiresIn, session.interval]);

  useEffect(() => {
    if (expired || pollError) return;
    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expired, pollError]);

  useEffect(() => {
    if (expired || pollError) return;
    let cancelled = false;
    let timeoutId: number | undefined;

    const scheduleNext = () => {
      if (!cancelled) {
        timeoutId = window.setTimeout(() => void tick(), intervalMsRef.current);
      }
    };

    const tick = async () => {
      const action = await runPollStep({
        isCancelled: () => cancelled,
        onAuthorized: (s) => onAuthorizedRef.current(s),
        onExpired: () => setExpired(true),
        onError: (msg) => setPollError(msg),
      });
      if (action === "stop") return;
      if (action === "slow_down") intervalMsRef.current += 2000;
      scheduleNext();
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [expired, pollError]);

  const qrSrc = `data:image/svg+xml;utf8,${encodeURIComponent(session.qrSvg)}`;
  const mins = Math.floor(remaining / 60);
  const secs = String(remaining % 60).padStart(2, "0");

  return (
    <div className="mt-4 rounded-2xl border border-[#0071e3]/20 bg-[#f5f9ff] p-4">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-semibold text-[#1d1d1f]">使用手机飞书扫码授权</span>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#6e6e73] hover:bg-black/[0.06]"
          aria-label="关闭扫码"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        <div className="relative shrink-0 overflow-hidden rounded-xl border border-black/[0.08] bg-white p-2 shadow-xs">
          <img
            src={qrSrc}
            alt="飞书扫码授权二维码"
            className={`h-40 w-40 ${expired ? "opacity-25 blur-[1px]" : ""}`}
          />
          {expired && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/75">
              <span className="text-[11.5px] font-medium text-[#1d1d1f]">二维码已过期</span>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed]"
              >
                <RefreshCw className="h-3 w-3" />
                重新获取
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2 text-[12px] text-[#424245]">
          {pollError ? (
            <div className="rounded-xl bg-[#fff2f2] px-3 py-2 text-[#d70015]">{pollError}</div>
          ) : (
            <div className="flex items-center gap-1.5 font-medium text-[#0071e3]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                等待手机确认中（剩余 {mins}:{secs}）
              </span>
            </div>
          )}

          {session.userCode && (
            <div className="flex items-center gap-2">
              <span className="text-[#86868b]">核对码</span>
              <code className="rounded-md bg-white px-2 py-0.5 font-mono text-[12px] font-semibold tracking-wider text-[#1d1d1f] ring-1 ring-black/[0.08]">
                {session.userCode}
              </code>
            </div>
          )}

          <p className="text-[11.5px] leading-relaxed text-[#6e6e73]">
            无需配置回调地址。扫码确认后将自动保存令牌并立即启用飞书邮箱与审批连接器。
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={session.verificationUri}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <ExternalLink className="h-3 w-3" />
              浏览器打开授权页
            </a>
            {pollError && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed]"
              >
                <RefreshCw className="h-3 w-3" />
                重试扫码
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
