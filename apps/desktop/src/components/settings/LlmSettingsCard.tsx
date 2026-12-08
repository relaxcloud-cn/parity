import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Cpu, Database, Loader2, Radar, RefreshCw, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type LlmProviderPreset, detectProviderPreset } from "../../lib/llmProviders";
import { discoverLocalLlmGateways, fetchRemoteModels, updateSettings } from "../../lib/settingsApi";
import type { DesktopStatus } from "../../types/agui";
import type {
  DiscoveredGateway,
  DiscoveredModel,
  LlmSettings,
  SettingsPayload,
} from "../../types/settings";
import { LlmManualEndpointForm } from "./LlmManualEndpointForm";
import { ModelCombobox } from "./ModelCombobox";
import { ProviderCombobox } from "./ProviderCombobox";

interface LlmSettingsCardProps {
  status: DesktopStatus | null;
  llm: LlmSettings;
  disabled: boolean;
  onRefresh: () => void;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function normBase(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, "").replace("://localhost:", "://127.0.0.1:");
}

function pickRecommendedModel(gw: DiscoveredGateway): string {
  const preferred = gw.models.find(
    (m) => m.id.startsWith("auto/") || m.id.includes("gpt-4o") || m.id.includes("sonnet"),
  );
  return preferred?.id ?? gw.models[0]?.id ?? "";
}

export function LlmSettingsCard({
  status,
  llm,
  disabled,
  onRefresh,
  onUpdated,
  onNotice,
}: LlmSettingsCardProps) {
  const [gateways, setGateways] = useState<DiscoveredGateway[]>([]);
  const [probing, setProbing] = useState(false);
  const [selectedGatewayId, setSelectedGatewayId] = useState<string | null>(null);
  const [apiBase, setApiBase] = useState(llm.apiBase);
  const [model, setModel] = useState(llm.model);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [remoteModels, setRemoteModels] = useState<DiscoveredModel[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const runDiscover = async (notify: boolean) => {
    setProbing(true);
    try {
      const { gateways: found } = await discoverLocalLlmGateways();
      setGateways(found);
      const matched = found.find((g) => normBase(g.apiBase) === normBase(llm.apiBase));
      if (matched) {
        setSelectedGatewayId(matched.id);
        return;
      }
      if (!notify) return;
      if (found.length === 0) {
        onNotice("error", "未检测到运行中的本机模型服务（Magpie / Ollama / LM Studio）");
      } else {
        onNotice("success", `检测到 ${found.length} 个本机模型服务，可在服务商列表中选择`);
      }
    } catch {
      if (notify) onNotice("error", "检测本机模型服务失败");
    } finally {
      setProbing(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: probe local gateways once on mount
  useEffect(() => {
    void runDiscover(false);
  }, []);

  useEffect(() => {
    setApiBase(llm.apiBase);
    setModel(llm.model);
    setRemoteModels([]);
    const matched = gateways.find((g) => normBase(g.apiBase) === normBase(llm.apiBase));
    setSelectedGatewayId(matched ? matched.id : null);
  }, [llm.apiBase, llm.model, gateways]);

  const activeGateway = useMemo(
    () => (selectedGatewayId ? (gateways.find((g) => g.id === selectedGatewayId) ?? null) : null),
    [gateways, selectedGatewayId],
  );
  const activePreset = useMemo(() => detectProviderPreset(apiBase), [apiBase]);
  const selectedKey = activeGateway ? `gw:${activeGateway.id}` : `preset:${activePreset.id}`;
  const isConnectedToGw =
    activeGateway !== null && normBase(llm.apiBase) === normBase(activeGateway.apiBase);

  const handleSelectGateway = (gw: DiscoveredGateway) => {
    setSelectedGatewayId(gw.id);
    setApiBase(gw.apiBase);
    setRemoteModels([]);
  };

  const handleSelectPreset = (preset: LlmProviderPreset) => {
    setSelectedGatewayId(null);
    setRemoteModels([]);
    if (preset.id === "custom") {
      if (gateways.some((g) => normBase(g.apiBase) === normBase(apiBase))) {
        setApiBase("");
        setModel("");
      }
      return;
    }
    setApiBase(preset.apiBase);
    if (preset.defaultModel) setModel(preset.defaultModel);
  };

  const applyGatewayModel = async (gw: DiscoveredGateway, modelId: string) => {
    if (!modelId) return;
    setSaving(true);
    const sameGateway = normBase(llm.apiBase) === normBase(gw.apiBase);
    try {
      const next = await updateSettings({
        llm: {
          apiBase: gw.apiBase,
          model: modelId,
          apiKey: sameGateway && llm.hasApiKey ? "" : gw.defaultApiKey,
        },
      });
      onUpdated(next);
      onNotice(
        "success",
        sameGateway ? `已切换模型为 ${modelId}` : `已一键接入 ${gw.name}（${modelId}）`,
      );
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "切换模型失败");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManual = async () => {
    setSaving(true);
    try {
      const next = await updateSettings({
        llm: { apiBase: apiBase.trim(), model: model.trim(), apiKey },
      });
      setApiKey("");
      onUpdated(next);
      onNotice("success", "大模型配置已保存并立即生效");
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存大模型配置失败");
    } finally {
      setSaving(false);
    }
  };

  const handleFetchModels = async () => {
    setLoadingModels(true);
    try {
      const list = await fetchRemoteModels(apiBase, apiKey || undefined);
      setRemoteModels(list);
      onNotice(
        list.length === 0 ? "error" : "success",
        list.length === 0
          ? "该地址未返回可用模型列表"
          : `已拉取 ${list.length} 个可用模型，可直接选择`,
      );
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "拉取模型列表失败");
    } finally {
      setLoadingModels(false);
    }
  };

  const ready = Boolean(status?.hasLlm);

  return (
    <Card padding={4}>
      <VStack gap={4}>
        <HStack justify="between" align="center" gap={2}>
          <HStack align="center" gap={2}>
            <Cpu className="h-4 w-4 text-accent" />
            <Text size="base" weight="semibold">
              大模型配置
            </Text>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                ready ? "bg-success-muted text-success" : "bg-error-muted text-error"
              }`}
            >
              {ready ? "已就绪" : "待配置"}
            </span>
          </HStack>

          <button
            type="button"
            onClick={onRefresh}
            className="transition-colors inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-secondary hover:bg-muted hover:text-primary active:scale-[0.97]"
          >
            <RefreshCw className="h-3 w-3" />
            刷新状态
          </button>
        </HStack>

        <div className="space-y-3 text-[12px]">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-secondary">服务商</span>
              <button
                type="button"
                disabled={disabled || probing}
                onClick={() => void runDiscover(true)}
                className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary disabled:opacity-45"
              >
                {probing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Radar className="h-3 w-3" />
                )}
                检测本机服务
              </button>
            </div>
            <ProviderCombobox
              gateways={gateways}
              selectedKey={selectedKey}
              disabled={disabled}
              onSelectGateway={handleSelectGateway}
              onSelectPreset={handleSelectPreset}
            />
          </div>

          {activeGateway ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-secondary">模型</span>
                {isConnectedToGw && (
                  <span className="text-[11px] text-success">已接入 · 选择即生效</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[220px] flex-1">
                  <ModelCombobox
                    models={activeGateway.models}
                    value={isConnectedToGw ? llm.model : ""}
                    busy={saving}
                    disabled={disabled}
                    placeholder="搜索并一键切换模型…"
                    onSelect={(modelId) => void applyGatewayModel(activeGateway, modelId)}
                  />
                </div>
                {!isConnectedToGw && (
                  <button
                    type="button"
                    disabled={disabled || saving}
                    onClick={() =>
                      void applyGatewayModel(activeGateway, pickRecommendedModel(activeGateway))
                    }
                    className="transition-opacity inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-bg px-3.5 py-2 text-[11.5px] font-medium text-on-accent hover:opacity-90 active:scale-[0.98] disabled:opacity-45"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    一键接入
                  </button>
                )}
              </div>
            </div>
          ) : (
            <LlmManualEndpointForm
              preset={activePreset}
              apiBase={apiBase}
              model={model}
              apiKey={apiKey}
              hasApiKey={llm.hasApiKey}
              apiKeyMasked={llm.apiKeyMasked}
              remoteModels={remoteModels}
              loadingModels={loadingModels}
              saving={saving}
              disabled={disabled}
              onApiBaseChange={(val) => {
                setApiBase(val);
                setRemoteModels([]);
              }}
              onModelChange={setModel}
              onApiKeyChange={setApiKey}
              onClearRemoteModels={() => setRemoteModels([])}
              onFetchModels={() => void handleFetchModels()}
              onSave={() => void handleSaveManual()}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[11.5px] text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5" />
            <span>{status ? "本机安全台账存储已就绪" : "未连接本机服务"}</span>
          </span>
          <span>所有票据与台账仅保存在本机，不上传第三方云盘</span>
        </div>
      </VStack>
    </Card>
  );
}
