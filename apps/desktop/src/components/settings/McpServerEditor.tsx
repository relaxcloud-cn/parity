import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { CheckCircle2, ExternalLink, Plug, XCircle } from "lucide-react";
import { useState } from "react";
import { type McpTestResponse, type UpsertMcpServerPayload, testMcpServer } from "../../lib/mcpApi";

export interface McpDraft {
  id?: string | undefined;
  presetId?: string | null | undefined;
  name: string;
  url: string;
  apiKey: string;
  hasExistingKey: boolean;
  apiKeyMasked: string;
  apiKeyPlaceholder: string;
  authHeaderName: string;
  description: string;
  docsUrl?: string | undefined;
  enabled: boolean;
}

interface Props {
  draft: McpDraft;
  saving: boolean;
  onCancel: () => void;
  onSave: (payload: UpsertMcpServerPayload) => Promise<void>;
}

const INPUT_CLASS =
  "w-full rounded-xl border border-border bg-card px-3 py-2 text-[12.5px] text-primary outline-none transition-colors focus:border-accent";

function TestResultBanner({ result }: { result: McpTestResponse }) {
  const extra = result.tools.length > 6 ? ` 等 ${result.tools.length} 个` : "";
  return (
    <div
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] ${
        result.ok
          ? "border-success/30 bg-success/10 text-success"
          : "border-error/30 bg-error/10 text-error"
      }`}
    >
      {result.ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <div>{result.message}</div>
        {result.tools.length > 0 && (
          <div className="mt-1 truncate text-[11px] opacity-85">
            已发现工具：{result.tools.slice(0, 6).join("、")}
            {extra}
          </div>
        )}
      </div>
    </div>
  );
}

export function McpServerEditor({ draft, saving, onCancel, onSave }: Props) {
  const [name, setName] = useState(draft.name);
  const [url, setUrl] = useState(draft.url);
  const [apiKey, setApiKey] = useState(draft.apiKey);
  const [authHeaderName, setAuthHeaderName] = useState(draft.authHeaderName);
  const [description, setDescription] = useState(draft.description);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<McpTestResponse | null>(null);

  const buildPayload = (): UpsertMcpServerPayload => ({
    id: draft.id,
    presetId: draft.presetId,
    name: name.trim(),
    url: url.trim(),
    apiKey: apiKey.trim() || undefined,
    authHeaderName: authHeaderName.trim(),
    description: description.trim(),
    enabled: draft.enabled,
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testMcpServer(buildPayload()));
    } catch (err) {
      setTestResult({
        ok: false,
        toolCount: 0,
        tools: [],
        message: err instanceof Error ? err.message : "测试连接失败",
      });
    } finally {
      setTesting(false);
    }
  };

  const canSubmit = Boolean(name.trim() && url.trim());

  return (
    <Card padding={4} variant="muted" elevation="none">
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Text type="label" weight="semibold">
            {draft.id ? `编辑 MCP：${draft.name}` : `配置 MCP：${draft.name || "自定义远程 MCP"}`}
          </Text>
          {draft.docsUrl && (
            <a
              href={draft.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline"
            >
              申请 Key / 文档
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </HStack>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium text-secondary">服务名称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：高德地图 MCP"
              className={INPUT_CLASS}
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11.5px] font-medium text-secondary">
              API Key / Token {draft.hasExistingKey ? `（已保存：${draft.apiKeyMasked}）` : ""}
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                draft.hasExistingKey
                  ? "留空保持已保存的密钥"
                  : draft.apiKeyPlaceholder || "可选 API Key 或 Bearer Token"
              }
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="space-y-1">
          <span className="text-[11.5px] font-medium text-secondary">
            Streamable HTTP 地址（支持 {"{{api_key}}"} 占位符）
          </span>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://mcp.amap.com/mcp?key={{api_key}}"
            className={INPUT_CLASS}
          />
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium text-secondary">
              鉴权请求头（可选，如 Authorization）
            </span>
            <input
              type="text"
              value={authHeaderName}
              onChange={(e) => setAuthHeaderName(e.target.value)}
              placeholder="URL 已含 key 参数时可留空"
              className={INPUT_CLASS}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium text-secondary">用途说明（可选）</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例如：查询公司周边商户与打车起终点距离"
              className={INPUT_CLASS}
            />
          </label>
        </div>

        {testResult && <TestResultBanner result={testResult} />}

        <HStack hAlign="end" gap={2}>
          <Button size="sm" variant="ghost" label="取消" onClick={onCancel} />
          <Button
            size="sm"
            variant="secondary"
            isLoading={testing}
            isDisabled={!canSubmit || saving}
            label={testing ? "测试中…" : "测试连接"}
            icon={<Plug size={13} />}
            onClick={() => void handleTest()}
          />
          <Button
            size="sm"
            variant="primary"
            isLoading={saving}
            isDisabled={!canSubmit || testing}
            label={saving ? "保存中…" : "保存并发现工具"}
            onClick={() => void onSave(buildPayload())}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
