import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Settings,
} from "lucide-react";
import { useState } from "react";

interface ParsedFeishuError {
  kind: "scope" | "auth" | "generic";
  title: string;
  description: string;
  authUrl: string | null;
  scopes: string | null;
}

const URL_RE = /https:\/\/open\.feishu\.cn\/[^\s"'）)]+/;
const SCOPES_RE = /\[([^\]]*approval[^\]]*)\]/i;

function parseFeishuError(raw: string): ParsedFeishuError {
  const urlMatch = raw.match(URL_RE);
  const scopesMatch = raw.match(SCOPES_RE);

  if (raw.includes("99991672") || raw.includes("Access denied") || urlMatch) {
    return {
      kind: "scope",
      title: "飞书审批提交权限尚未开通",
      description:
        "请在飞书开放平台开通审批权限并发布应用版本，完成后点击下方「我已开通，继续提交」，当前已填好的审批单无需重填。",
      authUrl: urlMatch?.[0] ?? null,
      scopes: scopesMatch?.[1] ?? null,
    };
  }

  if (
    raw.includes("99991663") ||
    raw.includes("99991668") ||
    raw.includes("扫码授权") ||
    raw.includes("尚未绑定飞书审批模板")
  ) {
    return {
      kind: "auth",
      title: "飞书授权已失效或未绑定审批模板",
      description:
        "请前往「系统设置 → 飞书与收票邮箱」重新扫码授权或选择公司报销模板，配置完成后返回点击重试即可继续提交。",
      authUrl: null,
      scopes: null,
    };
  }

  return {
    kind: "generic",
    title: "提交飞书审批未成功",
    description: raw,
    authUrl: null,
    scopes: null,
  };
}

interface Props {
  error: string;
  retrying?: boolean;
  onRetry?: () => void;
  onOpenSettings: () => void;
}

export function FeishuErrorActionCard({ error, retrying = false, onRetry, onOpenSettings }: Props) {
  const [showRaw, setShowRaw] = useState(false);
  const parsed = parseFeishuError(error);

  return (
    <div className="rounded-xl border border-warning/35 bg-warning-muted/60 p-3.5 text-[12px]">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
          <AlertTriangle className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="font-semibold text-primary">{parsed.title}</div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-secondary">
              {parsed.description}
            </p>
            {parsed.scopes && (
              <div className="mt-1.5 text-[11px] text-secondary">
                所需权限：<span className="font-mono text-primary">{parsed.scopes}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {parsed.authUrl && (
              <a
                href={parsed.authUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-3 py-1.5 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                前往飞书开通权限
              </a>
            )}

            {parsed.kind === "auth" && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent-bg px-3 py-1.5 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90"
              >
                <Settings className="h-3.5 w-3.5" />
                前往系统设置配置
              </button>
            )}

            {onRetry && (
              <button
                type="button"
                disabled={retrying}
                onClick={onRetry}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[11.5px] font-medium text-primary transition-colors hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
                {parsed.kind === "scope" ? "我已开通，继续提交" : "重新提交"}
              </button>
            )}

            {parsed.kind !== "auth" && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-[11.5px] font-medium text-secondary transition-colors hover:bg-card/80 hover:text-primary"
              >
                <Settings className="h-3 w-3" />
                系统设置
              </button>
            )}

            {parsed.kind !== "generic" && (
              <button
                type="button"
                onClick={() => setShowRaw((v) => !v)}
                className="ml-auto inline-flex cursor-pointer items-center gap-0.5 text-[11px] text-secondary hover:text-primary"
              >
                {showRaw ? "收起详情" : "查看详情"}
                {showRaw ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>

          {showRaw && (
            <div className="break-all rounded-lg border border-border/70 bg-card/80 px-2.5 py-2 font-mono text-[10.5px] text-secondary">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
