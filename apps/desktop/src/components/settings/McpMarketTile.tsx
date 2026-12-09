import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ExternalLink, MapPin, Plug, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { McpPreset, McpServerSummary, UpsertMcpServerPayload } from "../../lib/mcpApi";

interface Props {
  preset: McpPreset;
  server?: McpServerSummary | undefined;
  disabled: boolean;
  busy: boolean;
  onSave: (payload: UpsertMcpServerPayload) => Promise<void>;
  onToggle: (server: McpServerSummary) => Promise<void>;
  onSync: (server: McpServerSummary) => Promise<void>;
  onDelete: (server: McpServerSummary) => Promise<void>;
}

const INPUT_CLASS =
  "w-full rounded-xl border border-border bg-card px-3 py-1.5 text-[12px] text-primary outline-none transition-colors focus:border-accent";

function PresetIcon({ id }: { id: string }) {
  if (id === "amap" || id === "baidu-map") return <MapPin className="h-4 w-4 text-accent" />;
  return <Plug className="h-4 w-4 text-accent" />;
}

function getStatusBadge(server?: McpServerSummary) {
  if (!server) return null;
  if (!server.enabled) return <Badge variant="neutral" label="已停用" />;
  if (server.toolCount > 0)
    return <Badge variant="success" label={`已接入 · ${server.toolCount} 工具`} />;
  return <Badge variant="warning" label="待同步" />;
}

function TileFooterActions({
  preset,
  server,
  editing,
  canSave,
  disabled,
  busy,
  onStartEdit,
  onCancelEdit,
  onSubmit,
  onToggle,
  onSync,
  onDelete,
}: {
  preset: McpPreset;
  server?: McpServerSummary | undefined;
  editing: boolean;
  canSave: boolean;
  disabled: boolean;
  busy: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSubmit: () => void;
  onToggle: (s: McpServerSummary) => void;
  onSync: (s: McpServerSummary) => void;
  onDelete: (s: McpServerSummary) => void;
}) {
  if (editing) {
    return (
      <HStack gap={1.5}>
        <Button size="sm" variant="ghost" label="取消" onClick={onCancelEdit} />
        <Button
          size="sm"
          variant="primary"
          isLoading={busy}
          isDisabled={disabled || !canSave}
          label="保存并启用"
          onClick={onSubmit}
        />
      </HStack>
    );
  }
  if (!server) {
    return (
      <Button
        size="sm"
        variant="primary"
        isDisabled={disabled || busy}
        label="接入"
        onClick={onStartEdit}
      />
    );
  }
  return (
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
        variant="secondary"
        isDisabled={disabled || busy}
        label={preset.requiresApiKey ? "改 Key" : "修改"}
        onClick={onStartEdit}
      />
      <Button
        size="sm"
        variant="ghost"
        isDisabled={disabled || busy}
        label="移除"
        onClick={() => onDelete(server)}
      />
    </HStack>
  );
}

export function McpMarketTile({
  preset,
  server,
  disabled,
  busy,
  onSave,
  onToggle,
  onSync,
  onDelete,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [url, setUrl] = useState(server?.url ?? preset.urlTemplate);
  const needsUrlInput = !preset.urlTemplate;

  const handleSubmit = async () => {
    const targetUrl = needsUrlInput ? url.trim() : preset.urlTemplate;
    if (!targetUrl) return;
    await onSave({
      id: server?.id,
      presetId: preset.id,
      name: preset.name,
      url: targetUrl,
      apiKey: apiKey.trim() || undefined,
      authHeaderName: preset.authHeaderName,
      description: preset.description,
      enabled: true,
    });
    setApiKey("");
    setEditing(false);
  };

  const hasKey = Boolean(apiKey.trim() || server?.hasApiKey);
  const canSave = (!needsUrlInput || Boolean(url.trim())) && (!preset.requiresApiKey || hasKey);
  const toolsSummary =
    server && server.toolNames.length > 0 && !editing
      ? `${server.toolNames.slice(0, 4).join("、")}${server.toolNames.length > 4 ? ` 等 ${server.toolNames.length} 项` : ""}`
      : null;

  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-muted/40 p-3.5 transition-colors hover:border-accent/40">
      <VStack gap={2}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack vAlign="center" gap={2}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-muted">
              <PresetIcon id={preset.id} />
            </span>
            <Text type="label" weight="semibold">
              {preset.name}
            </Text>
          </HStack>
          <HStack vAlign="center" gap={1}>
            {getStatusBadge(server) ?? <Badge variant="info" label={preset.category} />}
          </HStack>
        </HStack>

        <Text type="supporting" color="secondary">
          {preset.description}
        </Text>

        {toolsSummary && (
          <div className="truncate text-[11px] text-secondary">可用能力：{toolsSummary}</div>
        )}

        {editing && (
          <VStack gap={2}>
            {needsUrlInput && (
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="填入 MCP 服务地址（https://...）"
                className={INPUT_CLASS}
              />
            )}
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                server?.hasApiKey
                  ? `已保存 ${server.apiKeyMasked}，留空保持不变`
                  : preset.apiKeyPlaceholder
              }
              className={INPUT_CLASS}
            />
          </VStack>
        )}
      </VStack>

      <HStack hAlign="between" vAlign="center" gap={2}>
        {preset.docsUrl ? (
          <a
            href={preset.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11.5px] text-secondary hover:text-accent"
          >
            获取 Key
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span />
        )}

        <TileFooterActions
          preset={preset}
          server={server}
          editing={editing}
          canSave={canSave}
          disabled={disabled}
          busy={busy}
          onStartEdit={() => {
            if (server) setUrl(server.url);
            setEditing(true);
          }}
          onCancelEdit={() => setEditing(false)}
          onSubmit={() => void handleSubmit()}
          onToggle={(s) => void onToggle(s)}
          onSync={(s) => void onSync(s)}
          onDelete={(s) => void onDelete(s)}
        />
      </HStack>
    </div>
  );
}
