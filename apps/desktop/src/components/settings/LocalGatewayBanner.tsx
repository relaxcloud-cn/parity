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
      <div className="mt-3 flex items-center justify-between rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-[11.5px] text-[#6e6e73]">
        <span>本机已启动 Magpie / Ollama / LM Studio？可自动识别并一键导入可用模型。</span>
        <button
          type="button"
          disabled={disabled || probing}
          onClick={() => void runDiscover(true)}
          className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[0.09] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-45"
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
    <div className="mt-3.5 rounded-2xl border border-[#0071e3]/20 bg-[#f4f8ff] p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
          <span className="font-semibold text-[#1d1d1f]">{activeGw.name}</span>
          {activeGw.version && (
            <span className="apple-num rounded-full bg-white px-2 py-0.5 text-[10.5px] text-[#6e6e73] ring-1 ring-black/[0.06]">
              v{activeGw.version}
            </span>
          )}
          <span className="apple-num rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3]">
            {activeGw.models.length} 个模型
          </span>
          {isConnectedToGw && (
            <span className="rounded-full bg-[#34c759]/15 px-2 py-0.5 text-[10.5px] font-medium text-[#1d7a36]">
              已接入
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={probing}
          onClick={() => void runDiscover(true)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0071e3] hover:underline disabled:opacity-50"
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
              className={`apple-ease rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                gw.id === activeGw.id
                  ? "bg-[#0071e3] text-white"
                  : "bg-white text-[#6e6e73] ring-1 ring-black/[0.08] hover:text-[#1d1d1f]"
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
            className="apple-ease inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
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
