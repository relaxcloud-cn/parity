import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, CheckCircle2, Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type CloudDownloadSession,
  clearCloudDownloadSession,
  markCloudDownloadCompleted,
  openCloudInvoiceDownload,
  subscribeCloudDownloadSession,
  subscribeCloudInvoiceDownloaded,
} from "../lib/cloudDownload";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

type CopiedField = "name" | "tax" | null;

function getAssistHint(session: CloudDownloadSession): string {
  if (session.status === "downloaded") {
    return `已接收「${session.fileName ?? "发票原件"}」，正在自动解析并更新到原记录。`;
  }
  if (session.isDesktop) {
    return "请在弹出的开票窗口中填写抬头并下载 PDF/OFD，下载完成后将自动关窗并归档。";
  }
  return "已在新标签页打开开票页，下载 PDF/OFD 后直接拖回本页即可自动解析归档。";
}

function AssistActions({
  session,
  buyerName,
  buyerTaxId,
  copiedField,
  onCopy,
}: {
  session: CloudDownloadSession;
  buyerName: string;
  buyerTaxId: string;
  copiedField: CopiedField;
  onCopy: (field: "name" | "tax", value: string) => void;
}) {
  return (
    <HStack gap={1.5} wrap="wrap">
      {buyerName && (
        <Button
          size="sm"
          variant="secondary"
          label={copiedField === "name" ? "已复制抬头" : "复制抬头"}
          icon={copiedField === "name" ? <Check size={13} /> : <Copy size={13} />}
          onClick={() => onCopy("name", buyerName)}
        />
      )}
      {buyerTaxId && (
        <Button
          size="sm"
          variant="secondary"
          label={copiedField === "tax" ? "已复制税号" : "复制税号"}
          icon={copiedField === "tax" ? <Check size={13} /> : <Copy size={13} />}
          onClick={() => onCopy("tax", buyerTaxId)}
        />
      )}
      {session.url && (
        <Button
          size="sm"
          variant="ghost"
          label="重新打开窗口"
          icon={<ExternalLink size={13} />}
          onClick={() =>
            void openCloudInvoiceDownload(session.url, session.invoiceId, session.vendor)
          }
        />
      )}
    </HStack>
  );
}

export function CloudDownloadAssistBar() {
  const config = useWorkbenchStore((s) => s.config);
  const [session, setSession] = useState<CloudDownloadSession | null>(null);
  const [copiedField, setCopiedField] = useState<CopiedField>(null);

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

  const buyerName = config?.company.buyer_name?.trim() ?? "";
  const buyerTaxId = config?.company.buyer_tax_id?.trim() ?? "";
  const isDone = session.status === "downloaded";

  const handleCopy = (field: "name" | "tax", value: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((cur) => (cur === field ? null : cur)), 1800);
    });
  };

  return (
    <div className="no-print fixed top-14 left-1/2 z-40 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2">
      <Card
        padding={3}
        variant="default"
        elevation="high"
        style={{
          borderLeft: isDone ? "3px solid var(--color-success)" : "3px solid var(--color-accent)",
        }}
      >
        <VStack gap={2}>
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
            <IconButton
              size="sm"
              variant="ghost"
              label="关闭提示"
              icon={<X size={14} />}
              onClick={clearCloudDownloadSession}
            />
          </HStack>

          <Text type="supporting" color="secondary">
            {getAssistHint(session)}
          </Text>

          {!isDone && (
            <AssistActions
              session={session}
              buyerName={buyerName}
              buyerTaxId={buyerTaxId}
              copiedField={copiedField}
              onCopy={handleCopy}
            />
          )}
        </VStack>
      </Card>
    </div>
  );
}
