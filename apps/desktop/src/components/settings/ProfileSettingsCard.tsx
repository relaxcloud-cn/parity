import { Building2, ChevronDown, ChevronUp, Loader2, Plus, RotateCcw, Save, X } from "lucide-react";
import { useEffect, useState } from "react";
import { updateSettings } from "../../lib/settingsApi";
import type { CompanySettings, ProfileSettings, SettingsPayload } from "../../types/settings";

interface ProfileSettingsCardProps {
  profile: ProfileSettings;
  company: CompanySettings;
  allowedDownloadDomains: string[];
  defaultAllowedDownloadDomains: string[];
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

interface DomainWhitelistEditorProps {
  domains: string[];
  defaultDomains: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}

function DomainWhitelistEditor({
  domains,
  defaultDomains,
  disabled,
  onChange,
}: DomainWhitelistEditorProps) {
  const [draft, setDraft] = useState("");

  const addDraft = () => {
    const cleaned =
      draft
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .split("/")[0] ?? "";
    if (!cleaned || domains.includes(cleaned)) {
      setDraft("");
      return;
    }
    onChange([...domains, cleaned]);
    setDraft("");
  };

  const mergeDefaults = () => {
    const merged = Array.from(new Set([...domains, ...defaultDomains]));
    onChange(merged);
  };

  const missingCount = defaultDomains.filter((d) => !domains.includes(d)).length;

  return (
    <div className="mt-2.5 space-y-2.5 rounded-2xl bg-[#f5f5f7]/70 p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-[#6e6e73]">
          已内置诺诺、百望、12306、滴滴、携程、美团、京东等常见平台；仅当遇到小众开票平台时才需补充。
        </span>
        {missingCount > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={mergeDefaults}
            className="inline-flex items-center gap-1 rounded-full border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#f5f9ff] disabled:opacity-50"
          >
            <RotateCcw className="h-3 w-3" />
            补全常见平台（+{missingCount}）
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {domains.map((domain) => (
          <span
            key={domain}
            className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[11px] text-[#424245]"
          >
            {domain}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(domains.filter((d) => d !== domain))}
              className="text-[#86868b] hover:text-[#d70015] disabled:opacity-40"
              aria-label={`移除 ${domain}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addDraft();
            }
          }}
          placeholder="补充自定义域名，如 example-fapiao.cn"
          className="flex-1 rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
        />
        <button
          type="button"
          disabled={disabled || !draft.trim()}
          onClick={addDraft}
          className="inline-flex items-center gap-1 rounded-full border border-black/[0.1] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          添加
        </button>
      </div>
    </div>
  );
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
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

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

  return (
    <section className="apple-surface rounded-[20px] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#1d1d1f]">
          <Building2 className="h-4 w-4 text-[#6e6e73]" />
          个人与开票抬头信息
        </div>
        <button
          type="button"
          disabled={disabled || saving}
          onClick={() => void handleSave()}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#3a3a3c] disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          保存抬头与个人信息
        </button>
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-[#6e6e73]">
        用于自动校验电子发票的购方名称与纳税人识别号，并在生成报销单据时自动填充报销人姓名、部门与职务。
      </p>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">报销人姓名</span>
          <input
            type="text"
            value={name}
            disabled={disabled}
            onChange={(e) => setName(e.target.value)}
            placeholder="张三"
            className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">所属部门</span>
          <input
            type="text"
            value={department}
            disabled={disabled}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="技术部"
            className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">职务</span>
          <input
            type="text"
            value={title}
            disabled={disabled}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="工程师"
            className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </label>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">公司购方名称</span>
          <input
            type="text"
            value={buyerName}
            disabled={disabled}
            onChange={(e) => setBuyerName(e.target.value)}
            placeholder="示例科技有限公司"
            className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium text-[#6e6e73]">纳税人识别号</span>
          <input
            type="text"
            value={buyerTaxId}
            disabled={disabled}
            onChange={(e) => setBuyerTaxId(e.target.value)}
            placeholder="91110000XXXXXXXXXX"
            className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </label>
      </div>

      <div className="mt-3.5 border-t border-black/[0.05] pt-3">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
        >
          {showAdvanced ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          {domains.length > 0
            ? `可信开票平台白名单（已启用 ${domains.length} 个平台）`
            : "可信开票平台白名单（已内置常见平台）"}
        </button>

        {showAdvanced && (
          <DomainWhitelistEditor
            domains={domains}
            defaultDomains={defaultAllowedDownloadDomains}
            disabled={disabled}
            onChange={setDomains}
          />
        )}
      </div>
    </section>
  );
}
