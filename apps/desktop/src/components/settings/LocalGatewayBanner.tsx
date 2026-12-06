import { Check, Loader2, Radar, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { discoverLocalLlmGateways, updateSettings } from "../../lib/settingsApi";
import type { DiscoveredGateway, SettingsPayload } from "../../types/settings";

interface Props {
  currentApiBase: string;
  currentModel: string;
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function pickInitialModel(gw: DiscoveredGateway, currentApiBase: string, currentModel: string) {
  if (
    currentApiBase.replace(/\/+$/, "") === gw.apiBase.replace(/\/+$/, "") &&
    gw.models.some((m) => m.id === currentModel)
  ) {
    return currentModel;
  }
  const preferred = gw.models.find(
    (m) => m.id.startsWith("auto/") || m.id.includes("gpt-4o") || m.id.includes("sonnet"),
  );
  return preferred?.id ?? gw.models[0]?.id ?? "";
}

export function LocalGatewayBanner({
  currentApiBase,
  currentModel,
  disabled,
  onUpdated,
  onNotice,
}: Props) {
  const [gateways, setGateways] = useState<DiscoveredGateway[]>([]);
  const [probing, setProbing] = useState(false);
  const [selectedGwId, setSelectedGwId] = useState<string>("");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [filter, setFilter] = useState("");
  const [applying, setApplying] = useState(false);

  const runDiscover = async (notifyEmpty: boolean) => {
    setProbing(true);
    try {
      const res = await discoverLocalLlmGateways();
      setGateways(res.gateways);
      const first = res.gateways[0];
      if (first) {
        setSelectedGwId(first.id);
        setSelectedModel(pickInitialModel(first, currentApiBase, currentModel));
      } else if (notifyEmpty) {
        onNotice("error", "未在本机探测到运行中的 Magpie / Ollama / LM Studio 网关");
      }
    } catch {
      if (notifyEmpty) onNotice("error", "探测本机模型网关失败");
    } finally {
      setProbing(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount to auto-detect local gateways
  useEffect(() => {
    void runDiscover(false);
  }, []);

  const activeGw = gateways.find((g) => g.id === selectedGwId) ?? gateways[0];
  const filteredModels = useMemo(() => {
    if (!activeGw) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return activeGw.models;
    return activeGw.models.filter((m) => m.id.toLowerCase().includes(q));
  }, [activeGw, filter]);

  const handleSelectGateway = (gw: DiscoveredGateway) => {
    setSelectedGwId(gw.id);
    setFilter("");
    setSelectedModel(pickInitialModel(gw, currentApiBase, currentModel));
  };

  const handleApply = async () => {
    if (!activeGw || !selectedModel) return;
    setApplying(true);
    try {
      const next = await updateSettings({
        llm: {
          apiBase: activeGw.apiBase,
          model: selectedModel,
          apiKey: activeGw.defaultApiKey,
        },
      });
      onUpdated(next);
      onNotice("success", `已一键接入 ${activeGw.name}（${selectedModel}）`);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "一键接入失败");
    } finally {
      setApplying(false);
    }
  };

  if (!activeGw) {
    return (
      <div className="mt-3 flex items-center justify-between rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-[11.5px] text-[#6e6e73]">
        <span>本机运行着 Magpie / Ollama / LM Studio？可自动探测并一键导入模型。</span>
        <button
          type="button"
          disabled={disabled || probing}
          onClick={() => void runDiscover(true)}
          className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[0.09] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-45"
        >
          {probing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3" />}
          探测本地网关
        </button>
      </div>
    );
  }

  const alreadyUsing = currentApiBase.replace(/\/+$/, "") === activeGw.apiBase.replace(/\/+$/, "");

  return (
    <div className="mt-3.5 rounded-2xl border border-[#0071e3]/20 bg-[#f4f8ff] p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
          <span className="font-semibold text-[#1d1d1f]">检测到 {activeGw.name}</span>
          {activeGw.version && (
            <span className="apple-num rounded-full bg-white px-2 py-0.5 text-[10.5px] text-[#6e6e73] ring-1 ring-black/[0.06]">
              v{activeGw.version}
            </span>
          )}
          <span className="apple-num rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3]">
            {activeGw.models.length} 个可用模型
          </span>
        </div>

        <button
          type="button"
          disabled={probing}
          onClick={() => void runDiscover(true)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0071e3] hover:underline disabled:opacity-50"
        >
          {probing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3" />}
          重新探测
        </button>
      </div>

      {gateways.length > 1 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {gateways.map((gw) => (
            <button
              key={gw.id}
              type="button"
              onClick={() => handleSelectGateway(gw)}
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
        <div className="relative min-w-[140px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
          <input
            value={filter}
            onChange={(e) => {
              const nextQ = e.target.value;
              setFilter(nextQ);
              const q = nextQ.trim().toLowerCase();
              const match = activeGw.models.find((m) => m.id.toLowerCase().includes(q));
              if (match) setSelectedModel(match.id);
            }}
            placeholder="过滤模型名（如 claude / gpt / glm）…"
            className="w-full rounded-xl border border-black/[0.09] bg-white py-1.5 pr-2.5 pl-8 text-[11.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
          />
        </div>

        <select
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          className="min-w-[200px] flex-[1.4] rounded-xl border border-black/[0.09] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] outline-none focus:border-[#0071e3]"
        >
          {filteredModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
              {m.ownedBy ? ` (${m.ownedBy})` : ""}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={disabled || applying || !selectedModel}
          onClick={() => void handleApply()}
          className="apple-ease inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          {applying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          {alreadyUsing
            ? "一键切换模型"
            : `一键接入 ${activeGw.id === "magpie" ? "Magpie" : "此网关"}`}
        </button>
      </div>
    </div>
  );
}
