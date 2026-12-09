import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Pencil, Plug, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_MCP_PRESETS,
  type McpPreset,
  type McpServerSummary,
  type UpsertMcpServerPayload,
  deleteMcpServer,
  fetchMcpServers,
  saveMcpServer,
  testMcpServer,
} from "../../lib/mcpApi";
import { McpMarketTile } from "./McpMarketTile";
import { type McpDraft, McpServerEditor } from "./McpServerEditor";

interface Props {
  disabled: boolean;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function emptyCustomDraft(): McpDraft {
  return {
    name: "",
    url: "",
    apiKey: "",
    hasExistingKey: false,
    apiKeyMasked: "",
    apiKeyPlaceholder: "可选 API Key / Bearer Token",
    authHeaderName: "Authorization",
    description: "",
    enabled: true,
  };
}

function draftFromServer(server: McpServerSummary): McpDraft {
  return {
    id: server.id,
    presetId: server.presetId,
    name: server.name,
    url: server.url,
    apiKey: "",
    hasExistingKey: server.hasApiKey,
    apiKeyMasked: server.apiKeyMasked,
    apiKeyPlaceholder: "留空保持已保存的密钥",
    authHeaderName: server.authHeaderName,
    description: server.description,
    enabled: server.enabled,
  };
}

function CustomServerRow({
  server,
  disabled,
  busy,
  onToggle,
  onSync,
  onEdit,
  onDelete,
}: {
  server: McpServerSummary;
  disabled: boolean;
  busy: boolean;
  onToggle: (s: McpServerSummary) => void;
  onSync: (s: McpServerSummary) => void;
  onEdit: (s: McpServerSummary) => void;
  onDelete: (s: McpServerSummary) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <HStack vAlign="center" gap={1.5} wrap="wrap">
          <Text type="label" weight="semibold">
            {server.name}
          </Text>
          <Badge
            variant={server.enabled && server.toolCount > 0 ? "success" : "neutral"}
            label={
              !server.enabled
                ? "已停用"
                : server.toolCount > 0
                  ? `已接入 · ${server.toolCount} 工具`
                  : "待同步"
            }
          />
        </HStack>
        {server.description && (
          <Text type="supporting" color="secondary">
            {server.description}
          </Text>
        )}
      </div>
      <HStack gap={1}>
        <Button
          size="sm"
          variant="ghost"
          isDisabled={disabled || busy}
          label={server.enabled ? "停用" : "启用"}
          onClick={() => onToggle(server)}
        />
        <Button
          size="sm"
          variant="ghost"
          isLoading={busy}
          isDisabled={disabled}
          label="同步"
          icon={<RefreshCw size={12} />}
          onClick={() => onSync(server)}
        />
        <Button
          size="sm"
          variant="ghost"
          isDisabled={disabled || busy}
          label="编辑"
          icon={<Pencil size={12} />}
          onClick={() => onEdit(server)}
        />
        <Button
          size="sm"
          variant="ghost"
          isDisabled={disabled || busy}
          label="删除"
          icon={<Trash2 size={12} />}
          onClick={() => onDelete(server)}
        />
      </HStack>
    </div>
  );
}

export function McpSettingsCard({ disabled, onNotice }: Props) {
  const [servers, setServers] = useState<McpServerSummary[]>([]);
  const [presets, setPresets] = useState<McpPreset[]>(DEFAULT_MCP_PRESETS);
  const [customDraft, setCustomDraft] = useState<McpDraft | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchMcpServers();
      setServers(data.servers);
      if (data.presets.length > 0) setPresets(data.presets);
    } catch {
      // keep built-in DEFAULT_MCP_PRESETS visible even while backend restarts
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (payload: UpsertMcpServerPayload) => {
    const key = payload.presetId ?? payload.id ?? "custom";
    setBusyKey(key);
    try {
      const res = await saveMcpServer(payload);
      setServers(res.servers);
      setCustomDraft(null);
      if (res.warning) {
        onNotice("error", `已保存「${res.server.name}」，但连接发现工具失败：${res.warning}`);
      } else {
        onNotice("success", `已接入「${res.server.name}」，可用工具 ${res.server.toolCount} 个`);
      }
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存 MCP 配置失败");
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggle = async (server: McpServerSummary) => {
    setBusyKey(server.presetId ?? server.id);
    try {
      const res = await saveMcpServer({
        id: server.id,
        name: server.name,
        url: server.url,
        enabled: !server.enabled,
      });
      setServers(res.servers);
      onNotice("success", server.enabled ? `已停用「${server.name}」` : `已启用「${server.name}」`);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "切换状态失败");
    } finally {
      setBusyKey(null);
    }
  };

  const handleSync = async (server: McpServerSummary) => {
    setBusyKey(server.presetId ?? server.id);
    try {
      const res = await testMcpServer({ id: server.id, name: server.name, url: server.url });
      if (res.ok) {
        await load();
        onNotice("success", `「${server.name}」${res.message}`);
      } else {
        onNotice("error", `「${server.name}」${res.message}`);
      }
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "同步工具失败");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (server: McpServerSummary) => {
    setBusyKey(server.presetId ?? server.id);
    try {
      const res = await deleteMcpServer(server.id);
      setServers(res.servers);
      onNotice("success", `已移除「${server.name}」`);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "移除失败");
    } finally {
      setBusyKey(null);
    }
  };

  const presetIds = new Set(presets.map((p) => p.id));
  const extraCustomServers = servers.filter((s) => !s.presetId || !presetIds.has(s.presetId));

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0.5}>
            <HStack vAlign="center" gap={1.5}>
              <Plug size={15} className="text-accent" />
              <Text type="label" weight="semibold">
                MCP 扩展能力
              </Text>
            </HStack>
            <Text type="supporting" color="secondary">
              按需接入外部地理定位、日历与企业知识库服务，只需填入 Key
              即可让工作台与票夹助手自动调用。
            </Text>
          </VStack>
          <div className="shrink-0">
            <Button
              size="sm"
              variant="secondary"
              isDisabled={disabled}
              label="自定义 MCP"
              icon={<Plus size={13} />}
              onClick={() => setCustomDraft(emptyCustomDraft())}
            />
          </div>
        </HStack>

        {customDraft && (
          <McpServerEditor
            key={customDraft.id ?? "custom"}
            draft={customDraft}
            saving={busyKey === (customDraft.id ?? "custom")}
            onCancel={() => setCustomDraft(null)}
            onSave={handleSave}
          />
        )}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {presets.map((preset) => {
            const matched = servers.find((s) => s.presetId === preset.id);
            return (
              <McpMarketTile
                key={preset.id}
                preset={preset}
                server={matched}
                disabled={disabled}
                busy={busyKey === preset.id}
                onSave={handleSave}
                onToggle={handleToggle}
                onSync={handleSync}
                onDelete={handleDelete}
              />
            );
          })}
        </div>

        {extraCustomServers.length > 0 && (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              已接入的自定义 MCP
            </Text>
            {extraCustomServers.map((server) => (
              <CustomServerRow
                key={server.id}
                server={server}
                disabled={disabled}
                busy={busyKey === server.id}
                onToggle={(s) => void handleToggle(s)}
                onSync={(s) => void handleSync(s)}
                onEdit={(s) => setCustomDraft(draftFromServer(s))}
                onDelete={(s) => void handleDelete(s)}
              />
            ))}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}
