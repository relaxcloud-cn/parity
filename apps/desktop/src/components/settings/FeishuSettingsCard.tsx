import { ChevronDown, ChevronUp, Loader2, Mail, QrCode, Save, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { disconnectFeishu, startFeishuQrAuth, updateSettings } from "../../lib/settingsApi";
import type { DesktopStatus } from "../../types/agui";
import type {
  FeishuAuthStartResponse,
  FeishuSettings,
  SettingsPayload,
} from "../../types/settings";
import { FeishuApprovalTemplatePicker } from "./FeishuApprovalTemplatePicker";
import { FeishuQrPanel } from "./FeishuQrPanel";
import { FeishuQuickSetupPanel } from "./FeishuQuickSetupPanel";

interface FeishuSettingsCardProps {
  status: DesktopStatus | null;
  feishu: FeishuSettings;
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onStatusChanged: (status: DesktopStatus) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

interface FeishuCredentialFormProps {
  appId: string;
  appSecret: string;
  approvalCode: string;
  userOpenId: string;
  hasAppSecret: boolean;
  appSecretMasked: string;
  disabled: boolean;
  saving: boolean;
  onChange: (field: "appId" | "appSecret" | "approvalCode" | "userOpenId", value: string) => void;
  onSave: () => void;
}

function FeishuCredentialForm({
  appId,
  appSecret,
  approvalCode,
  userOpenId,
  hasAppSecret,
  appSecretMasked,
  disabled,
  saving,
  onChange,
  onSave,
}: FeishuCredentialFormProps) {
  return (
    <div className="mt-3 space-y-3 border-t border-black/[0.06] pt-3.5 text-[12px]">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">飞书应用标识</span>
          <input
            type="text"
            value={appId}
            disabled={disabled}
            onChange={(e) => onChange("appId", e.target.value)}
            placeholder="请输入飞书开放平台应用标识"
            className="mt-1 w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">
            应用密钥 {hasAppSecret ? `（已保存 ${appSecretMasked}）` : ""}
          </span>
          <input
            type="password"
            value={appSecret}
            disabled={disabled}
            onChange={(e) => onChange("appSecret", e.target.value)}
            placeholder={hasAppSecret ? "留空则保持当前密钥不变" : "请输入飞书应用密钥"}
            className="mt-1 w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
          />
        </label>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">审批模板编号（选填）</span>
          <input
            type="text"
            value={approvalCode}
            disabled={disabled}
            onChange={(e) => onChange("approvalCode", e.target.value)}
            placeholder="用于发起企业报销审批单"
            className="mt-1 w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">审批人账号标识（选填）</span>
          <input
            type="text"
            value={userOpenId}
            disabled={disabled}
            onChange={(e) => onChange("userOpenId", e.target.value)}
            placeholder="用于在审批单中关联当前员工"
            className="mt-1 w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/60 px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
          />
        </label>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={disabled || saving}
          onClick={onSave}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#3a3a3c] disabled:opacity-45"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          保存应用凭证
        </button>
      </div>
    </div>
  );
}

export function FeishuSettingsCard({
  status,
  feishu,
  disabled,
  onUpdated,
  onStatusChanged,
  onNotice,
}: FeishuSettingsCardProps) {
  const [form, setForm] = useState({
    appId: feishu.appId,
    appSecret: "",
    approvalCode: feishu.approvalCode,
    userOpenId: feishu.userOpenId,
  });
  const [showConfig, setShowConfig] = useState(false);
  const [saving, setSaving] = useState(false);
  const [startingQr, setStartingQr] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [qrSession, setQrSession] = useState<FeishuAuthStartResponse | null>(null);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      appId: feishu.appId,
      approvalCode: feishu.approvalCode,
      userOpenId: feishu.userOpenId,
    }));
  }, [feishu.appId, feishu.approvalCode, feishu.userOpenId]);

  const handleFieldChange = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = await updateSettings({ feishu: form });
      setForm((prev) => ({ ...prev, appSecret: "" }));
      onUpdated(next);
      onNotice("success", "企业服务应用凭证已保存并生效");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存应用凭证失败");
    } finally {
      setSaving(false);
    }
  };

  const handleStartQr = async () => {
    if (!form.appId.trim() || (!form.appSecret.trim() && !feishu.hasAppSecret)) {
      setShowConfig(true);
      onNotice("error", "请先填写飞书应用标识与密钥，再点击扫码连接");
      return;
    }
    setStartingQr(true);
    try {
      const creds: { appId?: string; appSecret?: string } = {};
      if (form.appId.trim()) creds.appId = form.appId.trim();
      if (form.appSecret.trim()) creds.appSecret = form.appSecret.trim();
      const session = await startFeishuQrAuth(creds);
      setForm((prev) => ({ ...prev, appSecret: "" }));
      setQrSession(session);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "无法生成飞书授权二维码");
    } finally {
      setStartingQr(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await disconnectFeishu();
      setQrSession(null);
      onStatusChanged(res.status);
      onNotice("success", "已断开企业邮箱授权，可随时重新扫码连接");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "断开授权失败");
    } finally {
      setDisconnecting(false);
    }
  };

  const connected = Boolean(status?.hasFeishuMail);

  return (
    <section className="apple-surface rounded-[20px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#1d1d1f]">
          <Mail className="h-4 w-4 text-[#0071e3]" />
          企业邮箱与审批服务
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled || startingQr}
            onClick={() => void handleStartQr()}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.97] disabled:opacity-45"
          >
            {startingQr ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <QrCode className="h-3.5 w-3.5" />
            )}
            {connected ? "重新扫码授权" : "飞书扫码连接"}
          </button>
          {connected && (
            <button
              type="button"
              disabled={disabled || disconnecting}
              onClick={() => void handleDisconnect()}
              className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#6e6e73] hover:bg-[#f5f5f7] hover:text-[#d70015] disabled:opacity-45"
            >
              <Unlink className="h-3 w-3" />
              断开
            </button>
          )}
        </div>
      </div>

      <div className="mt-3.5 divide-y divide-black/[0.05] rounded-2xl bg-[#f5f5f7]/75 px-4 text-[12px]">
        <div className="flex items-center justify-between py-2.5">
          <span className="text-[#6e6e73]">企业邮箱</span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-[#1d7a36]" : "bg-[#b25000]"}`}
            />
            <span className={connected ? "text-[#1d7a36]" : "text-[#b25000]"}>
              {connected ? "企业邮箱已连接" : "未授权企业邮箱"}
            </span>
          </span>
        </div>
        <div className="flex items-center justify-between py-2.5">
          <span className="text-[#6e6e73]">企业审批服务</span>
          <span
            className={
              status?.hasFeishuApproval
                ? "font-medium text-[#1d7a36]"
                : "font-medium text-[#86868b]"
            }
          >
            {status?.hasFeishuApproval ? "已配置审批流" : "待选择审批模板"}
          </span>
        </div>
      </div>

      <FeishuQuickSetupPanel
        hasCreds={Boolean(form.appId.trim() && feishu.hasAppSecret)}
        disabled={disabled}
        onRegistered={onUpdated}
        onNotice={onNotice}
      />

      <FeishuApprovalTemplatePicker
        connected={connected}
        currentCode={form.approvalCode}
        disabled={disabled}
        onUpdated={onUpdated}
        onNotice={onNotice}
      />

      {qrSession && (
        <FeishuQrPanel
          session={qrSession}
          onAuthorized={(nextStatus) => {
            setQrSession(null);
            onStatusChanged(nextStatus);
            onNotice("success", "飞书扫码授权成功，企业邮箱与审批服务已立即生效");
          }}
          onRetry={() => void handleStartQr()}
          onCancel={() => setQrSession(null)}
        />
      )}

      <div className="mt-3 flex items-center justify-between">
        <span className="text-[11.5px] text-[#86868b]">授权凭证安全保存在本机，到期自动续期。</span>
        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0071e3] hover:underline"
        >
          {showConfig ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          {showConfig ? "收起应用凭证" : "配置应用凭证"}
        </button>
      </div>

      {showConfig && (
        <FeishuCredentialForm
          appId={form.appId}
          appSecret={form.appSecret}
          approvalCode={form.approvalCode}
          userOpenId={form.userOpenId}
          hasAppSecret={feishu.hasAppSecret}
          appSecretMasked={feishu.appSecretMasked}
          disabled={disabled}
          saving={saving}
          onChange={handleFieldChange}
          onSave={() => void handleSave()}
        />
      )}
    </section>
  );
}
