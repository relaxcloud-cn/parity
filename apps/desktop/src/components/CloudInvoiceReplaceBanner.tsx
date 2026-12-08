import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, Copy, ExternalLink, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { openCloudInvoiceDownload } from "../lib/cloudDownload";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow } from "../types/agui";

interface Props {
  row: InvoiceRow;
}

export function CloudInvoiceReplaceBanner({ row }: Props) {
  const { running, config, startPrompt } = useWorkbenchStore(
    useShallow((s) => ({
      running: s.running,
      config: s.config,
      startPrompt: s.startPrompt,
    })),
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copiedBilling, setCopiedBilling] = useState(false);

  const needsOriginal =
    Boolean(row.sourceUrl) || (row.hasOriginalFile === false && row.amountYuan === "0.00");
  if (!needsOriginal) return null;

  const hasBilling = Boolean(
    config?.company.buyer_name?.trim() || config?.company.buyer_tax_id?.trim(),
  );

  const handleCopyBilling = () => {
    if (!config) return;
    const text = [
      config.company.buyer_name ? `抬头：${config.company.buyer_name}` : "",
      config.company.buyer_tax_id ? `税号：${config.company.buyer_tax_id}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (!text) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedBilling(true);
      window.setTimeout(() => setCopiedBilling(false), 1800);
    });
  };

  const handleUploadReplace = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (uploaded.length > 0) {
        const hint = row.invoiceNumber ? `（发票号 ${row.invoiceNumber}）` : "";
        void startPrompt(
          `我已补充上传了「${row.vendor}」${hint}的原件文件，请解析该文件并将完整金额、日期、税额和文件路径更新合并到原记录（ID: ${row.id}），完成后执行防重核验。`,
          uploaded,
        );
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <Card
      padding={3}
      variant="muted"
      elevation="none"
      style={{ borderLeft: "3px solid var(--color-warning)" }}
    >
      <VStack gap={2}>
        <VStack gap={0.5}>
          <Text type="label" weight="semibold">
            待补传云端发票原件
          </Text>
          <Text type="supporting" color="secondary">
            {row.sourceUrl
              ? "点击打开下载页获取 PDF/OFD，桌面端将自动接管下载并更新金额；网页端下载后点击右侧按钮上传替换。"
              : "当前票据缺少 PDF/OFD 原件，上传后将自动解析并补全金额与明细。"}
          </Text>
        </VStack>

        <input
          ref={inputRef}
          type="file"
          accept={UPLOAD_ACCEPT}
          onChange={(e) => void handleUploadReplace(e.target.files)}
          style={{ display: "none" }}
        />

        <HStack gap={2} wrap="wrap">
          {row.sourceUrl && (
            <Button
              size="sm"
              variant="primary"
              label="打开开票 / 下载窗口"
              icon={<ExternalLink size={13} />}
              onClick={() => void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor)}
            />
          )}
          {row.sourceUrl && hasBilling && (
            <Button
              size="sm"
              variant="secondary"
              label={copiedBilling ? "已复制抬头税号" : "复制抬头税号"}
              icon={copiedBilling ? <Check size={13} /> : <Copy size={13} />}
              onClick={handleCopyBilling}
            />
          )}
          <Button
            size="sm"
            variant="secondary"
            isLoading={uploading}
            isDisabled={running}
            label={uploading ? "上传中…" : "上传原件替换"}
            icon={<Upload size={13} />}
            onClick={() => inputRef.current?.click()}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
