export interface McpServerSummary {
  id: string;
  name: string;
  presetId: string | null;
  url: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  authHeaderName: string;
  enabled: boolean;
  description: string;
  toolCount: number;
  toolNames: string[];
}

export interface McpPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  urlTemplate: string;
  requiresApiKey: boolean;
  apiKeyPlaceholder: string;
  authHeaderName: string;
  docsUrl: string;
}

export interface McpListResponse {
  servers: McpServerSummary[];
  presets: McpPreset[];
}

export interface UpsertMcpServerPayload {
  id?: string | undefined;
  name: string;
  presetId?: string | null | undefined;
  url: string;
  apiKey?: string | undefined;
  clearApiKey?: boolean | undefined;
  authHeaderName?: string | undefined;
  enabled?: boolean | undefined;
  description?: string | undefined;
}

export interface McpTestResponse {
  ok: boolean;
  toolCount: number;
  tools: string[];
  message: string;
}

export const DEFAULT_MCP_PRESETS: McpPreset[] = [
  {
    id: "amap",
    name: "高德地图",
    category: "地理定位",
    description:
      "查公司、餐厅与酒店地址坐标，测算打车起终点与公司/机场距离，自动区分工作餐、加班打车与差旅。",
    urlTemplate: "https://mcp.amap.com/mcp?key={{api_key}}",
    requiresApiKey: true,
    apiKeyPlaceholder: "填入高德开放平台 Web 服务 Key",
    authHeaderName: "",
    docsUrl: "https://console.amap.com/dev/key/app",
  },
  {
    id: "baidu-map",
    name: "百度地图",
    category: "地理定位",
    description: "国内主流 POI 检索与地理编码服务，辅助识别发票商户城市归属与距办公地距离。",
    urlTemplate: "https://mcp.map.baidu.com/mcp?ak={{api_key}}",
    requiresApiKey: true,
    apiKeyPlaceholder: "填入百度地图开放平台 AK",
    authHeaderName: "",
    docsUrl: "https://lbsyun.baidu.com/apiconsole/key",
  },
  {
    id: "calendar-kb",
    name: "日历 / 企业知识库",
    category: "日程与上下文",
    description: "接入飞书/钉钉日历、Notion 或企业项目台账 MCP，按消费日期自动补齐出差与招待事由。",
    urlTemplate: "",
    requiresApiKey: false,
    apiKeyPlaceholder: "可选 Bearer Token",
    authHeaderName: "Authorization",
    docsUrl: "",
  },
];

export async function fetchMcpServers(): Promise<McpListResponse> {
  const res = await fetch("/api/mcp/servers");
  const data = (await res.json()) as McpListResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `加载 MCP 配置失败（${res.status}）`);
  return data;
}

export async function saveMcpServer(payload: UpsertMcpServerPayload): Promise<{
  ok: boolean;
  server: McpServerSummary;
  servers: McpServerSummary[];
  warning?: string | null;
}> {
  const res = await fetch("/api/mcp/servers", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    ok: boolean;
    server: McpServerSummary;
    servers: McpServerSummary[];
    warning?: string | null;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `保存 MCP 配置失败（${res.status}）`);
  return data;
}

export async function deleteMcpServer(id: string): Promise<{
  ok: boolean;
  servers: McpServerSummary[];
}> {
  const res = await fetch(`/api/mcp/servers/${encodeURIComponent(id)}`, { method: "DELETE" });
  const data = (await res.json()) as { ok: boolean; servers: McpServerSummary[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? `删除 MCP 配置失败（${res.status}）`);
  return data;
}

export async function testMcpServer(payload: UpsertMcpServerPayload): Promise<McpTestResponse> {
  const res = await fetch("/api/mcp/servers/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as McpTestResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `测试 MCP 连接失败（${res.status}）`);
  return data;
}
