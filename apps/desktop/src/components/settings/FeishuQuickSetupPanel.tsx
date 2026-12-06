import { ExternalLink, Laptop, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  importLocalLarkCli,
  pollFeishuAppRegistration,
  startFeishuAppRegistration,
} from "../../lib/settingsApi";
import type { FeishuAuthStartResponse, SettingsPayload } from "../../types/settings";

interface Props {
  hasCreds: boolean;
  disabled: boolean;
  onRegistered: (settings: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

async function runRegPollStep(handlers: {
  isCancelled: () => boolean;
  onSuccess: (settings: SettingsPayload) => void;
  onStopError: (msg: string) => void;
}): Promise<"continue" | "slow_down" | "stop"> {
  try {
    const res = await pollFeishuAppRegistration();
    if (handlers.isCancelled()) return "stop";
    if (res.state === "registered" && res.settings) {
      handlers.onSuccess(res.settings);
      return "stop";
    }
    if (res.state === "expired" || res.state === "error") {
      handlers.onStopError(res.message ?? "开通链接已过期，请重新生成");
      return "stop";
    }
    return res.state === "slow_down" ? "slow_down" : "continue";
  } catch {
    return handlers.isCancelled() ? "stop" : "continue";
  }
}

export function FeishuQuickSetupPanel({ hasCreds, disabled, onRegistered, onNotice }: Props) {
  const [importing, setImporting] = useState(false);
  const [startingReg, setStartingReg] = useState(false);
  const [regSession, setRegSession] = useState<FeishuAuthStartResponse | null>(null);
  const onRegisteredRef = useRef(onRegistered);
  const onNoticeRef = useRef(onNotice);
  onRegisteredRef.current = onRegistered;
  onNoticeRef.current = onNotice;

  useEffect(() => {
    if (!regSession) return;
    let cancelled = false;
    let intervalMs = Math.max(regSession.interval, 3) * 1000;
    let timer: number | undefined;

    const tick = async () => {
      const outcome = await runRegPollStep({
        isCancelled: () => cancelled,
        onSuccess: (settings) => {
          setRegSession(null);
          onRegisteredRef.current(settings);
          onNoticeRef.current("success", "飞书应用已一键开通并自动写入凭证，可直接扫码授权！");
        },
        onStopError: (msg) => {
          setRegSession(null);
          onNoticeRef.current("error", msg);
        },
      });
      if (outcome === "stop") return;
      if (outcome === "slow_down") intervalMs += 2000;
      timer = window.setTimeout(() => void tick(), intervalMs);
    };

    timer = window.setTimeout(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [regSession]);

  const handleImportLocal = async () => {
    setImporting(true);
    try {
      const res = await importLocalLarkCli();
      onRegistered(res.settings);
      onNotice("success", "已自动导入本机 lark-cli 飞书应用配置");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "未检测到本机 lark-cli 配置");
    } finally {
      setImporting(false);
    }
  };

  const handleStartRegister = async () => {
    setStartingReg(true);
    try {
      const session = await startFeishuAppRegistration();
      setRegSession(session);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "启动一键开通失败");
    } finally {
      setStartingReg(false);
    }
  };

  if (hasCreds && !regSession) return null;

  return (
    <div className="mt-3 rounded-2xl border border-[#0071e3]/20 bg-[#f5f9ff] p-3.5 text-[12px]">
      {!regSession ? (
        <>
          <div className="font-semibold text-[#1d1d1f]">免开发者后台 · 快速接入飞书</div>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#6e6e73]">
            无需手动去飞书开放平台创建应用：可直接网页一键开通个人应用，或自动导入本机已配置的
            lark-cli。
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled || startingReg}
              onClick={() => void handleStartRegister()}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-45"
            >
              {startingReg ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              网页 / 扫码一键开通飞书应用
            </button>
            <button
              type="button"
              disabled={disabled || importing}
              onClick={() => void handleImportLocal()}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.09] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-45"
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
              ) : (
                <Laptop className="h-3.5 w-3.5 text-[#6e6e73]" />
              )}
              探测并导入本机 lark-cli
            </button>
          </div>
        </>
      ) : (
        <div>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#1d1d1f]">扫码或在浏览器完成一键开通</span>
            <button
              type="button"
              onClick={() => setRegSession(null)}
              className="rounded-full p-1 text-[#6e6e73] hover:bg-black/[0.06]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(regSession.qrSvg)}`}
              alt="飞书一键开通二维码"
              className="h-32 w-32 shrink-0 rounded-xl border border-black/[0.08] bg-white p-1.5"
            />
            <div className="space-y-2 text-[11.5px] text-[#6e6e73]">
              <p>手机飞书扫码或点击下方链接完成确认，系统会自动回填 App ID 与密钥。</p>
              <a
                href={regSession.verificationUri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1 text-[11.5px] font-medium text-white hover:bg-[#0077ed]"
              >
                <ExternalLink className="h-3 w-3" />
                在浏览器中一键开通
              </a>
              <div className="flex items-center gap-1.5 text-[11px] text-[#0071e3]">
                <Loader2 className="h-3 w-3 animate-spin" />
                等待飞书确认中…（确认码 {regSession.userCode}）
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
