import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ExternalLink } from "lucide-react";
import { openCloudInvoiceDownload } from "../../lib/cloudDownload";
import { finishAssistantMessage } from "../../lib/workbenchReducers";
import type { InvoiceRow, TimelineItem, UploadedAttachment } from "../../types/agui";

export function buildUserTimelineItem(text: string, files: UploadedAttachment[]): TimelineItem {
  const prompt = text.trim() || "请解析刚刚放入票夹的票据或截图，完成配对、防重并整理入夹";
  return {
    kind: "user",
    id: `u_${Date.now()}`,
    text: prompt,
    ...(files.length > 0 ? { attachments: files } : {}),
  };
}

export function appendInboxError(prev: TimelineItem[], err: unknown): TimelineItem[] {
  const msg = err instanceof Error ? err.message : "票夹助手暂时不可用";
  return [
    ...finishAssistantMessage(prev),
    { kind: "assistant", id: `err_${Date.now()}`, text: `整理未完成：${msg}` },
  ];
}

export function toChatHistory(
  items: TimelineItem[],
): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const item of items) {
    if (item.kind === "user" && item.text.trim()) {
      out.push({ role: "user", content: item.text });
    } else if (item.kind === "assistant" && item.text.trim()) {
      out.push({ role: "assistant", content: item.text });
    }
  }
  return out;
}

export function PendingCloudDownloadsBar({ rows }: { rows: InvoiceRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mx-4 mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent-muted/40 px-3 py-2">
      <Text type="supporting" color="primary">
        检测到 {rows.length} 张待下载原件的云端开票链接
      </Text>
      <HStack gap={1.5} wrap="wrap">
        {rows.slice(0, 2).map((row) => (
          <Button
            key={row.id}
            size="sm"
            variant="primary"
            label={rows.length === 1 ? "打开开票 / 下载窗口" : `打开：${row.vendor.slice(0, 8)}`}
            icon={<ExternalLink size={13} />}
            onClick={() => void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor)}
          />
        ))}
      </HStack>
    </div>
  );
}
