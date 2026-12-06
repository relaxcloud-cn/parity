import { ChevronDown, ChevronUp, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { MailAccountUpdate, MailProtocol } from "../../types/settings";

interface MailPreset {
  id: string;
  name: string;
  imapHost: string;
  pop3Host: string;
}

const MAIL_PRESETS: MailPreset[] = [
  { id: "qq", name: "QQ 邮箱", imapHost: "imap.qq.com", pop3Host: "pop.qq.com" },
  { id: "163", name: "网易 163", imapHost: "imap.163.com", pop3Host: "pop.163.com" },
  {
    id: "exmail",
    name: "腾讯企业邮",
    imapHost: "imap.exmail.qq.com",
    pop3Host: "pop.exmail.qq.com",
  },
  {
    id: "aliyun",
    name: "阿里企业邮",
    imapHost: "imap.qiye.aliyun.com",
    pop3Host: "pop3.qiye.aliyun.com",
  },
  { id: "gmail", name: "Gmail", imapHost: "imap.gmail.com", pop3Host: "pop.gmail.com" },
  {
    id: "outlook",
    name: "Outlook",
    imapHost: "outlook.office365.com",
    pop3Host: "outlook.office365.com",
  },
];

export function defaultPort(protocol: MailProtocol, useTls: boolean): number {
  if (protocol === "imap") return useTls ? 993 : 143;
  return useTls ? 995 : 110;
}

function matchPreset(host: string): MailPreset | undefined {
  const lower = host.trim().toLowerCase();
  return MAIL_PRESETS.find((p) => p.imapHost === lower || p.pop3Host === lower);
}

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white";

function buildServerSummary(draft: MailAccountUpdate): string {
  if (!draft.host) {
    return "请选择上方邮箱服务商，或展开填写自定义服务器";
  }
  const tls = draft.useTls ? "SSL/TLS" : "明文";
  const folder =
    draft.protocol === "imap" && draft.defaultFolder ? ` · 文件夹 ${draft.defaultFolder}` : "";
  return `服务器：${draft.host}:${draft.port} · ${tls}${folder}`;
}

interface AdvancedFieldsProps {
  draft: MailAccountUpdate;
  onChange: (next: MailAccountUpdate) => void;
  onLabelEdited: () => void;
}

function AdvancedFields({ draft, onChange, onLabelEdited }: AdvancedFieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="text-[11px] font-medium text-[#6e6e73]">显示名称</span>
        <input
          type="text"
          value={draft.label}
          onChange={(e) => {
            onLabelEdited();
            onChange({ ...draft, label: e.target.value });
          }}
          placeholder="例如：个人 QQ 邮箱"
          className={INPUT_CLS}
        />
      </label>
      <label className="block">
        <span className="text-[11px] font-medium text-[#6e6e73]">服务器地址</span>
        <input
          type="text"
          value={draft.host}
          onChange={(e) => onChange({ ...draft, host: e.target.value })}
          placeholder="imap.qq.com"
          className={INPUT_CLS}
        />
      </label>
      <div className="flex items-end gap-3">
        <label className="block flex-1">
          <span className="text-[11px] font-medium text-[#6e6e73]">端口</span>
          <input
            type="number"
            value={draft.port}
            onChange={(e) => onChange({ ...draft, port: Number.parseInt(e.target.value, 10) || 0 })}
            className={INPUT_CLS}
          />
        </label>
        <label className="mb-1.5 flex items-center gap-1.5 text-[12px] text-[#424245]">
          <input
            type="checkbox"
            checked={draft.useTls}
            onChange={(e) =>
              onChange({
                ...draft,
                useTls: e.target.checked,
                port: defaultPort(draft.protocol, e.target.checked),
              })
            }
          />
          SSL/TLS
        </label>
      </div>
      {draft.protocol === "imap" && (
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">默认收票文件夹（可选）</span>
          <input
            type="text"
            value={draft.defaultFolder ?? ""}
            onChange={(e) => onChange({ ...draft, defaultFolder: e.target.value })}
            placeholder="INBOX 或 发票"
            className={INPUT_CLS}
          />
        </label>
      )}
    </div>
  );
}

interface MailAccountEditorProps {
  draft: MailAccountUpdate;
  isEditing: boolean;
  saving: boolean;
  testing: boolean;
  onChange: (next: MailAccountUpdate) => void;
  onCancel: () => void;
  onTest: () => void;
  onSave: () => void;
}

export function MailAccountEditor({
  draft,
  isEditing,
  saving,
  testing,
  onChange,
  onCancel,
  onTest,
  onSave,
}: MailAccountEditorProps) {
  const activePreset = matchPreset(draft.host);
  const [showAdvanced, setShowAdvanced] = useState(!activePreset && Boolean(draft.host));
  const [labelEdited, setLabelEdited] = useState(isEditing);

  const selectPreset = (preset: MailPreset) => {
    const host = draft.protocol === "imap" ? preset.imapHost : preset.pop3Host;
    onChange({
      ...draft,
      label: labelEdited ? draft.label : preset.name,
      host,
      port: defaultPort(draft.protocol, true),
      useTls: true,
    });
  };

  const selectCustom = () => {
    setShowAdvanced(true);
    if (activePreset) {
      onChange({ ...draft, host: "", label: labelEdited ? draft.label : "" });
    }
  };

  const switchProtocol = (protocol: MailProtocol) => {
    const host = activePreset
      ? protocol === "imap"
        ? activePreset.imapHost
        : activePreset.pop3Host
      : draft.host;
    onChange({ ...draft, protocol, host, port: defaultPort(protocol, draft.useTls) });
  };

  return (
    <div className="mt-3.5 space-y-3 border-t border-black/[0.06] pt-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {MAIL_PRESETS.map((p) => {
            const active = activePreset?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPreset(p)}
                className={`apple-ease rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  active
                    ? "bg-[#1d1d1f] text-white"
                    : "border border-black/[0.08] bg-[#f5f5f7]/70 text-[#424245] hover:bg-[#eaeaee]"
                }`}
              >
                {p.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={selectCustom}
            className={`apple-ease rounded-full px-2.5 py-1 text-[11px] font-medium ${
              !activePreset && showAdvanced
                ? "bg-[#1d1d1f] text-white"
                : "border border-black/[0.08] bg-white text-[#6e6e73] hover:bg-[#f5f5f7]"
            }`}
          >
            自定义
          </button>
        </div>

        <div className="inline-flex rounded-xl bg-[#f5f5f7] p-0.5 text-[11px]">
          {(["imap", "pop3"] as const).map((proto) => (
            <button
              key={proto}
              type="button"
              onClick={() => switchProtocol(proto)}
              className={`apple-ease rounded-[9px] px-2.5 py-1 font-medium uppercase ${
                draft.protocol === proto
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
              }`}
            >
              {proto}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">邮箱账号</span>
          <input
            type="text"
            value={draft.username}
            onChange={(e) => onChange({ ...draft, username: e.target.value })}
            placeholder="name@example.com"
            className={INPUT_CLS}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">
            授权码 / 密码{isEditing ? "（留空保持不变）" : ""}
          </span>
          <input
            type="password"
            value={draft.password ?? ""}
            onChange={(e) => onChange({ ...draft, password: e.target.value })}
            placeholder={isEditing ? "••••••••" : "邮箱客户端专用授权码"}
            className={INPUT_CLS}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f5f5f7]/65 px-3 py-2 text-[11.5px] text-[#6e6e73]">
        <span>{buildServerSummary(draft)}</span>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="inline-flex items-center gap-0.5 font-medium text-[#0071e3] hover:underline"
        >
          {showAdvanced ? "收起高级参数" : "高级参数"}
          {showAdvanced ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {showAdvanced && (
        <AdvancedFields
          draft={draft}
          onChange={onChange}
          onLabelEdited={() => setLabelEdited(true)}
        />
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="apple-ease rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[11.5px] font-medium text-[#6e6e73] hover:bg-[#f5f5f7]"
        >
          取消
        </button>
        <button
          type="button"
          disabled={testing || saving}
          onClick={onTest}
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#0071e3]/25 bg-white px-3.5 py-1.5 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#f4f8ff] disabled:opacity-45"
        >
          {testing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {testing ? "测试中…" : "测试连接"}
        </button>
        <button
          type="button"
          disabled={saving || testing}
          onClick={onSave}
          className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          {saving ? "保存中…" : "保存邮箱"}
        </button>
      </div>
    </div>
  );
}
