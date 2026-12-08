import { Building2, Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { updateSettings } from "../../lib/settingsApi";
import type { CompanySettings, ProfileSettings, SettingsPayload } from "../../types/settings";
import { DomainWhitelistSection } from "./DomainWhitelistSection";

interface ProfileSettingsCardProps {
  profile: ProfileSettings;
  company: CompanySettings;
  allowedDownloadDomains: string[];
  defaultAllowedDownloadDomains: string[];
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

export function ProfileSettingsCard({
  profile,
  company,
  allowedDownloadDomains,
  defaultAllowedDownloadDomains,
  disabled,
  onUpdated,
  onNotice,
}: ProfileSettingsCardProps) {
  const [name, setName] = useState(profile.name);
  const [department, setDepartment] = useState(profile.department);
  const [title, setTitle] = useState(profile.title);
  const [buyerName, setBuyerName] = useState(company.buyerName);
  const [buyerTaxId, setBuyerTaxId] = useState(company.buyerTaxId);
  const [domains, setDomains] = useState<string[]>(allowedDownloadDomains);
  const [saving, setSaving] = useState(false);
  const [savingDomains, setSavingDomains] = useState(false);

  useEffect(() => {
    setName(profile.name);
    setDepartment(profile.department);
    setTitle(profile.title);
    setBuyerName(company.buyerName);
    setBuyerTaxId(company.buyerTaxId);
    setDomains(allowedDownloadDomains);
  }, [profile, company, allowedDownloadDomains]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = await updateSettings({
        profile: { name, department, title },
        company: { buyerName, buyerTaxId },
        allowedDownloadDomains: domains,
      });
      onUpdated(next);
      onNotice("success", "个人与开票抬头信息已保存并生效");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存抬头信息失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDomainsChange = async (nextDomains: string[]) => {
    const prevDomains = domains;
    setDomains(nextDomains);
    setSavingDomains(true);
    try {
      const next = await updateSettings({ allowedDownloadDomains: nextDomains });
      onUpdated(next);
      onNotice("success", "可信开票平台白名单已保存并生效");
    } catch (err) {
      setDomains(prevDomains);
      onNotice("error", err instanceof Error ? err.message : "保存白名单失败");
    } finally {
      setSavingDomains(false);
    }
  };

  return (
    <section className="border border-border bg-card shadow-xs rounded-[20px] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-primary">
          <Building2 className="h-4 w-4 text-secondary" />
          个人与开票抬头信息
        </div>
        <button
          type="button"
          disabled={disabled || saving}
          onClick={() => void handleSave()}
          className="transition-opacity inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          保存抬头与个人信息
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="text-[11px] font-medium text-secondary">报销人姓名</span>
          <input
            type="text"
            value={name}
            disabled={disabled}
            onChange={(e) => setName(e.target.value)}
            placeholder="张三"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-secondary">所属部门</span>
          <input
            type="text"
            value={department}
            disabled={disabled}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="技术部"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-secondary">职务</span>
          <input
            type="text"
            value={title}
            disabled={disabled}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="工程师"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-secondary">公司购方名称</span>
          <input
            type="text"
            value={buyerName}
            disabled={disabled}
            onChange={(e) => setBuyerName(e.target.value)}
            placeholder="示例科技有限公司"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-secondary">纳税人识别号</span>
          <input
            type="text"
            value={buyerTaxId}
            disabled={disabled}
            onChange={(e) => setBuyerTaxId(e.target.value)}
            placeholder="91110000XXXXXXXXXX"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
      </div>

      <DomainWhitelistSection
        domains={domains}
        defaultDomains={defaultAllowedDownloadDomains}
        disabled={disabled || savingDomains}
        onChange={(next) => void handleDomainsChange(next)}
      />
    </section>
  );
}
