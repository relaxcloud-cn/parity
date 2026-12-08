import { ListFilter, Loader2, Save } from "lucide-react";
import type { LlmProviderPreset } from "../../lib/llmProviders";
import type { DiscoveredModel } from "../../types/settings";
import { ModelCombobox } from "./ModelCombobox";

interface LlmManualEndpointFormProps {
  preset: LlmProviderPreset;
  apiBase: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  remoteModels: DiscoveredModel[];
  loadingModels: boolean;
  saving: boolean;
  disabled: boolean;
  onApiBaseChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onClearRemoteModels: () => void;
  onFetchModels: () => void;
  onSave: () => void;
}

export function LlmManualEndpointForm({
  preset,
  apiBase,
  model,
  apiKey,
  hasApiKey,
  apiKeyMasked,
  remoteModels,
  loadingModels,
  saving,
  disabled,
  onApiBaseChange,
  onModelChange,
  onApiKeyChange,
  onClearRemoteModels,
  onFetchModels,
  onSave,
}: LlmManualEndpointFormProps) {
  const keyPlaceholder = hasApiKey
    ? `留空则保持当前密钥不变（已保存 ${apiKeyMasked}）`
    : preset.keyPlaceholder;

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
        <label className="block sm:col-span-3">
          <span className="text-[11.5px] font-medium text-secondary">接口地址（API Base）</span>
          <input
            type="text"
            value={apiBase}
            disabled={disabled}
            onChange={(e) => onApiBaseChange(e.target.value)}
            placeholder="请输入 OpenAI 兼容服务地址"
            className="mt-1.5 w-full rounded-xl border border-border bg-muted px-3 py-2 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
          />
        </label>

        <div className="block sm:col-span-2">
          <span className="flex items-center justify-between text-[11.5px] font-medium text-secondary">
            <span>模型</span>
            <span className="inline-flex items-center gap-2">
              {remoteModels.length > 0 && (
                <button
                  type="button"
                  onClick={onClearRemoteModels}
                  className="text-[10.5px] text-secondary hover:text-primary hover:underline"
                >
                  手动输入
                </button>
              )}
              <button
                type="button"
                disabled={disabled || loadingModels || !apiBase.trim()}
                onClick={onFetchModels}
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
          </span>
          {remoteModels.length > 0 ? (
            <div className="mt-1.5">
              <ModelCombobox
                models={remoteModels}
                value={model}
                disabled={disabled}
                placeholder="选择远端模型…"
                onSelect={onModelChange}
              />
            </div>
          ) : (
            <input
              type="text"
              value={model}
              disabled={disabled}
              onChange={(e) => onModelChange(e.target.value)}
              placeholder="例如 gpt-4o-mini / deepseek-chat"
              className="mt-1.5 w-full rounded-xl border border-border bg-muted px-3 py-2 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
            />
          )}
        </div>
      </div>

      {remoteModels.length === 0 && preset.suggestedModels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-secondary">推荐：</span>
          {preset.suggestedModels.map((suggested) => (
            <button
              key={suggested}
              type="button"
              disabled={disabled}
              onClick={() => onModelChange(suggested)}
              className={`transition-colors rounded-full px-2.5 py-0.5 text-[11px] ${
                model === suggested
                  ? "bg-accent-muted font-medium text-accent"
                  : "border border-border bg-card text-secondary hover:border-accent/50 hover:text-primary"
              }`}
            >
              {suggested}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block flex-1">
          <span className="text-[11.5px] font-medium text-secondary">
            API Key{preset.requiresKey ? "" : "（本机服务可选）"}
          </span>
          <input
            type="password"
            value={apiKey}
            disabled={disabled}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder={keyPlaceholder}
            className="mt-1.5 w-full rounded-xl border border-border bg-muted px-3 py-2 text-[12px] text-primary outline-none focus:border-accent focus:bg-card"
          />
        </label>

        <button
          type="button"
          disabled={disabled || saving || !apiBase.trim() || !model.trim()}
          onClick={onSave}
          className="transition-opacity inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent-bg px-4 py-2 text-[12px] font-medium text-on-accent hover:opacity-90 active:scale-[0.98] disabled:opacity-45"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          保存配置
        </button>
      </div>
    </>
  );
}
