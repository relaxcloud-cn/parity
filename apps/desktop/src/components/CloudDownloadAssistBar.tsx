import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { CheckCircle2, ExternalLink, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type CloudDownloadSession,
  clearCloudDownloadSession,
  markCloudDownloadCompleted,
  openCloudInvoiceDownload,
  subscribeCloudDownloadSession,
  subscribeCloudInvoiceDownloaded,
} from "../lib/cloudDownload";

function getAssistHint(session: CloudDownloadSession): string {
  if (session.status === "downloaded") {
    return `已接收「${session.fileName ?? "发票原件"}」，正在自动解析并更新到原记录。`;
  }
  if (session.isDesktop) {
    return "若页面需要填写开票信息，将自动尝试填入已配置的公司抬头与税号；下载 PDF/OFD 后自动关窗归档。";
  }
  return "已在新标签页打开开票页，下载 PDF/OFD 后直接拖回本页即可自动解析归档。";
}

export function CloudDownloadAssistBar() {
  const [session, setSession] = useState<CloudDownloadSession | null>(null);

  useEffect(() => subscribeCloudDownloadSession(setSession), []);

  useEffect(() => {
    return subscribeCloudInvoiceDownloaded((payload) => {
      markCloudDownloadCompleted(payload);
    });
  }, []);

  useEffect(() => {
    if (session?.status !== "downloaded") return;
    const timer = window.setTimeout(() => clearCloudDownloadSession(), 4000);
    return () => window.clearTimeout(timer);
  }, [session?.status]);

  if (!session) return null;

  const isDone = session.status === "downloaded";

  return (
    <div className="no-print fixed top-14 left-1/2 z-40 w-[min(600px,calc(100vw-2rem))] -translate-x-1/2">
      <Card
        padding={3}
        variant="default"
        elevation="high"
        style={{
          borderLeft: isDone ? "3px solid var(--color-success)" : "3px solid var(--color-accent)",
        }}
      >
        <VStack gap={1.5}>
          <HStack hAlign="between" vAlign="center" gap={2}>
            <HStack vAlign="center" gap={1.5}>
              {isDone ? (
                <CheckCircle2 size={15} className="shrink-0 text-success" />
              ) : (
                <Badge variant="info" label={session.isDesktop ? "内置开票窗口" : "新标签页开票"} />
              )}
              <Text type="label" weight="semibold">
                {isDone ? "已自动接收并归档" : `正在开票：${session.vendor || "电子发票"}`}
              </Text>
            </HStack>
            <HStack vAlign="center" gap={1}>
              {!isDone && session.url && (
                <Button
                  size="sm"
                  variant="ghost"
                  label="重新打开"
                  icon={<ExternalLink size={13} />}
                  onClick={() =>
                    void openCloudInvoiceDownload(session.url, session.invoiceId, session.vendor)
                  }
                />
              )}
              <IconButton
                size="sm"
                variant="ghost"
                label="关闭提示"
                icon={<X size={14} />}
                onClick={clearCloudDownloadSession}
              />
            </HStack>
          </HStack>

          <Text type="supporting" color="secondary">
            {getAssistHint(session)}
          </Text>
        </VStack>
      </Card>
    </div>
  );
}
