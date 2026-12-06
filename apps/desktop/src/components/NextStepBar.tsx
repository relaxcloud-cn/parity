import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import {
  AlertTriangle,
  CheckCheck,
  Download,
  FileSpreadsheet,
  Printer,
  Send,
  Sparkles,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

export function NextStepBar() {
  const {
    invoices,
    artifacts,
    running,
    timeline,
    desktopStatus,
    startPrompt,
    updateInvoiceStatus,
    openPrintPreview,
    setPreviewMode,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      artifacts: s.artifacts,
      running: s.running,
      timeline: s.timeline,
      desktopStatus: s.desktopStatus,
      startPrompt: s.startPrompt,
      updateInvoiceStatus: s.updateInvoiceStatus,
      openPrintPreview: s.openPrintPreview,
      setPreviewMode: s.setPreviewMode,
    })),
  );

  if (running) return null;
  const last = timeline[timeline.length - 1];
  if (last?.kind === "card" && last.state === "pending") return null;

  const duplicateRows = invoices.filter((i) => i.status === "duplicate_suspected");
  const pendingRows = invoices.filter((i) => i.status === "pending" || i.status === "needs_input");
  const confirmedRows = invoices.filter((i) => i.status === "confirmed");
  const latestZip = artifacts.find((a) => a.kind === "zip");

  const hasActions =
    duplicateRows.length > 0 ||
    pendingRows.length > 0 ||
    confirmedRows.length > 0 ||
    (invoices.length === 0 && Boolean(desktopStatus?.hasFeishuMail));

  if (!hasActions) return null;

  return (
    <div className="border-t border-border bg-muted/40 px-4 py-2">
      <HStack wrap="wrap" align="center" gap={1.5}>
        <HStack align="center" gap={1}>
          <Sparkles className="h-3 w-3 text-accent" />
          <Text size="xsm" color="secondary">
            下一步
          </Text>
        </HStack>

        {duplicateRows.length > 0 && (
          <Button
            variant="destructive"
            size="sm"
            label={`核对疑似重复（${duplicateRows.length}）`}
            icon={<AlertTriangle className="h-3 w-3" />}
            onClick={() =>
              void startPrompt(
                `当前有 ${duplicateRows.length} 笔疑似重复报销票据，请逐笔展示重复原因并弹出确认卡片`,
              )
            }
          />
        )}

        {pendingRows.length > 0 && (
          <Button
            variant="primary"
            size="sm"
            label={`一键确认全部待核验（${pendingRows.length} 笔）`}
            icon={<CheckCheck className="h-3 w-3" />}
            onClick={() =>
              void updateInvoiceStatus(
                pendingRows.map((r) => r.id),
                "confirmed",
              )
            }
          />
        )}

        {confirmedRows.length > 0 && (
          <>
            <Button
              variant="secondary"
              size="sm"
              label="预览与打印贴票单"
              icon={<Printer className="h-3 w-3" />}
              onClick={openPrintPreview}
            />

            {latestZip ? (
              <Button
                variant="secondary"
                size="sm"
                label="下载归档包（ZIP）"
                icon={<Download className="h-3 w-3" />}
                href={latestZip.url}
              />
            ) : (
              <Button
                variant="secondary"
                size="sm"
                label="生成贴票单与归档包"
                icon={<FileSpreadsheet className="h-3 w-3" />}
                onClick={() => {
                  setPreviewMode("sheet");
                  void startPrompt("为当前所有已确认可报销票据生成贴票单、汇总表与归档包");
                }}
              />
            )}

            {pendingRows.length === 0 && (
              <Button
                variant="ghost"
                size="sm"
                label="全部标记已报销（入防重台账）"
                icon={<Send className="h-3 w-3" />}
                onClick={() =>
                  void updateInvoiceStatus(
                    confirmedRows.map((r) => r.id),
                    "submitted",
                  )
                }
              />
            )}
          </>
        )}

        {invoices.length === 0 && desktopStatus?.hasFeishuMail && (
          <Button
            variant="secondary"
            size="sm"
            label="同步近 30 日邮箱发票"
            onClick={() => void startPrompt("同步近 30 日企业邮箱发票并执行合规与重复报销核验")}
          />
        )}
      </HStack>
    </div>
  );
}
