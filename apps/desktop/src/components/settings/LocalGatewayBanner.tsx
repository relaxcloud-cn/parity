import { Loader2, Radar, Sparkles, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { discoverLocalLlmGateways, updateSettings } from "../../lib/settingsApi";
import type { DiscoveredGateway, SettingsPayload } from "../../types/settings";
import { ModelCombobox } from "./ModelCombobox";

interface Props {
  currentApiBase: string;
  currentModel: string;
  hasApiKey: boolean;
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function normBase(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function pickRecommendedModel(gw: DiscoveredGateway): string {
  const preferred = gw.models.find(
    (m) => m.id.startsWith("auto/") || m.id.includes("gpt-4o") || m.id.includes("sonnet"),
  );
  return preferred?.id ?? gw.models[0]?.id ?? "";
}

export function LocalGatewayBanner({
  currentApiBase,
  currentModel,
  hasApiKey,
  disabled,
  onUpdated,
  onNotice,
}: Props) {
  const [gateways, setGateways] = useState<DiscoveredGateway[]>([]);
  const [probing, setProbing] = useState(false);
  const [selectedGwId, setSelectedGwId] = useState("");
  const [applying, setApplying] = useState(false);

  const runDiscover = async (notifyEmpty: boolean) => {
    setProbing(true);
    try {
      const res = await discoverLocalLlmGateways();
      setGateways(res.gateways);
      const matched = res.gateways.find((g) => normBase(g.apiBase) === normBase(currentApiBase));
      const picked = matched ?? res.gateways[0];
      if (picked) {
        setSelectedGwId(picked.id);
      } else if (notifyEmpty) {
        onNotice("error", "未检测到运行中的本机模型服务（Magpie / Ollama / LM Studio）");
      }
    } catch {
      if (notifyEmpty) onNotice("error", "检测本机模型服务失败");
    } finally {
      setProbing(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: probe local gateways once on mount
  useEffect(() => {
    void runDiscover(false);
  }, []);

  const activeGw = gateways.find((g) => g.id === selectedGwId) ?? gateways[0];

  const applyModel = async (gw: DiscoveredGateway, modelId: string) => {
    if (!modelId) return;
    setApplying(true);
    const sameGateway = normBase(currentApiBase) === normBase(gw.apiBase);
    try {
      const next = await updateSettings({
        llm: {
          apiBase: gw.apiBase,
          model: modelId,
          // 已接入同一网关且已有密钥时留空保留原密钥，避免误覆盖
          apiKey: sameGateway && hasApiKey ? "" : gw.defaultApiKey,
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
      setApplying(false);
    }
  };

  if (!activeGw) {
    return (
      <div className="mt-3 flex items-center justify-between rounded-2xl border border-dashed border-border bg-muted px-3.5 py-2.5 text-[11.5px] text-secondary">
        <span>本机已启动 Magpie / Ollama / LM Studio？可自动识别并一键导入可用模型。</span>
        <button
          type="button"
          disabled={disabled || probing}
          onClick={() => void runDiscover(true)}
          className="transition-colors inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-muted disabled:opacity-45"
        >
          {probing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3" />}
          检测本机服务
        </button>
      </div>
    );
  }

  const isConnectedToGw = normBase(currentApiBase) === normBase(activeGw.apiBase);
  const displayedModel = isConnectedToGw ? currentModel : "";

  return (
    <div className="mt-3.5 rounded-xl border border-[var(--color-border-blue)] bg-accent-muted/70 p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-accent" />
          <span className="font-semibold text-primary">{activeGw.name}</span>
          {activeGw.version && (
            <span className="tabular-nums rounded-full bg-card px-2 py-0.5 text-[10.5px] text-secondary ring-1 ring-black/[0.06]">
              v{activeGw.version}
            </span>
          )}
          <span className="tabular-nums rounded-full bg-accent-muted px-2 py-0.5 text-[10.5px] font-medium text-accent">
            {activeGw.models.length} 个模型
          </span>
          {isConnectedToGw && (
            <span className="rounded-full bg-success-muted px-2 py-0.5 text-[10.5px] font-medium text-success">
              已接入
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={probing}
          onClick={() => void runDiscover(true)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline disabled:opacity-50"
        >
          {probing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3" />}
          刷新
        </button>
      </div>

      {gateways.length > 1 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {gateways.map((gw) => (
            <button
              key={gw.id}
              type="button"
              onClick={() => setSelectedGwId(gw.id)}
              className={`transition-colors rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                gw.id === activeGw.id
                  ? "bg-accent-bg text-white"
                  : "bg-card text-secondary ring-1 ring-border hover:text-primary"
              }`}
            >
              {gw.name}（{gw.models.length}）
            </button>
          ))}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <div className="min-w-[240px] flex-1">
          <ModelCombobox
            models={activeGw.models}
            value={displayedModel}
            busy={applying}
            disabled={disabled}
            placeholder="点击搜索并一键切换模型…"
            onSelect={(modelId) => void applyModel(activeGw, modelId)}
          />
        </div>
        {!isConnectedToGw && (
          <button
            type="button"
            disabled={disabled || applying}
            onClick={() => void applyModel(activeGw, pickRecommendedModel(activeGw))}
            className="transition-colors inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-accent-bg active:scale-[0.98] disabled:opacity-45"
          >
            {applying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            一键接入
          </button>
        )}
      </div>
    </div>
  );
}
