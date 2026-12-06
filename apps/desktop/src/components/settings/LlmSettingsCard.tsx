import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  ListFilter,
  Loader2,
  RefreshCw,
  Save,
} from "lucide-react";
import { useEffect, useState } from "react";
import { fetchRemoteModels, updateSettings } from "../../lib/settingsApi";
import type { DesktopStatus } from "../../types/agui";
import type { DiscoveredModel, LlmSettings, SettingsPayload } from "../../types/settings";
import { LocalGatewayBanner } from "./LocalGatewayBanner";
import { ModelCombobox } from "./ModelCombobox";

interface LlmSettingsCardProps {
  status: DesktopStatus | null;
  llm: LlmSettings;
  disabled: boolean;
  onRefresh: () => void;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

export function LlmSettingsCard({
  status,
  llm,
  disabled,
  onRefresh,
  onUpdated,
  onNotice,
}: LlmSettingsCardProps) {
  const [apiBase, setApiBase] = useState(llm.apiBase);
  const [model, setModel] = useState(llm.model);
  const [apiKey, setApiKey] = useState("");
  const [showConfig, setShowConfig] = useState(false);
  const [saving, setSaving] = useState(false);
  const [remoteModels, setRemoteModels] = useState<DiscoveredModel[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    setApiBase(llm.apiBase);
    setModel(llm.model);
  }, [llm.apiBase, llm.model]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = await updateSettings({
        llm: { apiBase, model, apiKey },
      });
      setApiKey("");
      setShowConfig(false);
      onUpdated(next);
      onNotice("success", "大模型配置已保存并立即生效");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存引擎配置失败");
    } finally {
      setSaving(false);
    }
  };

  const handleFetchModels = async () => {
    setLoadingModels(true);
    try {
      const list = await fetchRemoteModels(apiBase, apiKey || undefined);
      setRemoteModels(list);
      if (list.length === 0) {
        onNotice("error", "该地址未返回可用模型列表");
      } else {
        onNotice("success", `已拉取 ${list.length} 个可用模型，可直接选择`);
      }
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "拉取模型列表失败");
    } finally {
      setLoadingModels(false);
    }
  };

  const ready = Boolean(status?.hasLlm);

  return (
    <section className="border border-border bg-card shadow-xs rounded-[20px] p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold text-primary">
          <Cpu className="h-4 w-4 text-[#4f46e5]" />
          大模型配置与本地存储
        </span>
        <button
          type="button"
          onClick={onRefresh}
          className="transition-colors inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-secondary hover:bg-muted active:scale-[0.97]"
        >
          <RefreshCw className="h-3 w-3" />
          刷新状态
        </button>
      </div>

      <div className="mt-3.5 divide-y divide-border rounded-2xl bg-muted px-4 text-[12px]">
        <div className="flex items-center justify-between py-2.5">
          <span className="text-secondary">大模型状态</span>
          <span className="inline-flex items-center gap-2">
            {ready && llm.model && (
              <span className="rounded-md bg-card px-2 py-0.5 text-[11px] text-secondary ring-1 ring-black/[0.06]">
                {llm.model}
              </span>
            )}
            <span className={ready ? "font-medium text-success" : "font-medium text-error"}>
              {ready ? "大模型已就绪" : "待配置大模型"}
            </span>
          </span>
        </div>
        <div className="flex items-center justify-between py-2.5">
          <span className="inline-flex items-center gap-1.5 text-secondary">
            <Database className="h-3.5 w-3.5" />
            本地台账存储
          </span>
          <span className="text-[11.5px] font-medium text-primary">
            {status ? "本机安全存储已就绪" : "未连接本机服务"}
          </span>
        </div>
      </div>

      <LocalGatewayBanner
        currentApiBase={llm.apiBase}
        currentModel={llm.model}
        hasApiKey={llm.hasApiKey}
        disabled={disabled}
        onUpdated={onUpdated}
        onNotice={onNotice}
      />

      <div className="mt-3 flex items-center justify-between">
        <span className="text-[11.5px] text-secondary">
          所有票据与台账数据仅保存在本机，不上传第三方云盘。
        </span>
        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
        >
          {showConfig ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          {showConfig ? "收起手动配置" : "手动配置 / 远程接口"}
        </button>
      </div>

      {showConfig && (
        <div className="mt-3 space-y-3 border-t border-border pt-3.5 text-[12px]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block sm:col-span-2">
              <span className="text-[11px] font-medium text-secondary">引擎服务地址</span>
              <input
                type="text"
                value={apiBase}
                disabled={disabled}
                onChange={(e) => setApiBase(e.target.value)}
                placeholder="请输入 OpenAI 兼容服务地址"
                className="mt-1 w-full rounded-xl border border-border bg-muted px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
              />
            </label>
            <div className="block">
              <span className="flex items-center justify-between text-[11px] font-medium text-secondary">
                <span>核验模型</span>
                <button
                  type="button"
                  disabled={disabled || loadingModels || !apiBase.trim()}
                  onClick={() => void handleFetchModels()}
                  className="inline-flex items-center gap-0.5 text-[10.5px] text-accent hover:underline disabled:opacity-40"
                >
                  {loadingModels ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <ListFilter className="h-2.5 w-2.5" />
                  )}
                  拉取列表
                </button>
              </span>
              {remoteModels.length > 0 ? (
                <div className="mt-1">
                  <ModelCombobox
                    models={remoteModels}
                    value={model}
                    disabled={disabled}
                    placeholder="选择远端模型…"
                    onSelect={setModel}
                  />
                </div>
              ) : (
                <input
                  type="text"
                  value={model}
                  disabled={disabled}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="例如 gpt-4o-mini"
                  className="mt-1 w-full rounded-xl border border-border bg-muted px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
                />
              )}
            </div>
          </div>
          <label className="block">
            <span className="text-[11px] font-medium text-secondary">
              访问密钥 {llm.hasApiKey ? `（已保存 ${llm.apiKeyMasked}）` : ""}
            </span>
            <input
              type="password"
              value={apiKey}
              disabled={disabled}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={llm.hasApiKey ? "留空则保持当前密钥不变" : "请输入引擎访问密钥"}
              className="mt-1 w-full rounded-xl border border-border bg-muted px-3 py-1.5 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
            />
          </label>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={disabled || saving}
              onClick={() => void handleSave()}
              className="transition-opacity inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-on-accent hover:opacity-90 disabled:opacity-45"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              保存引擎配置
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
