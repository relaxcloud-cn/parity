import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Download, Eye, FileText, Printer } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { printBookletSectionsPdf } from "../lib/printBooklet";
import { type SheetTab, useWorkbenchStore } from "../lib/useWorkbenchStore";
import { InvoiceInspectorPanel } from "./InvoiceInspectorPanel";
import { StudioDeliveryBar } from "./StudioDeliveryBar";
import { EditableReimbursementSheet } from "./sheets/EditableReimbursementSheet";
import { OriginalAttachmentsPrintSection } from "./sheets/OriginalAttachmentsPrintSection";
import { PrintPreviewModal } from "./sheets/PrintPreviewModal";

export function StudioPane() {
  const {
    invoices,
    config,
    previewMode,
    setPreviewMode,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
    savePaperPrint,
    setSavePaperPrint,
    artifacts,
    startPrompt,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      config: s.config,
      previewMode: s.previewMode,
      setPreviewMode: s.setPreviewMode,
      sheetTab: s.sheetTab,
      setSheetTab: s.setSheetTab,
      printModalOpen: s.printModalOpen,
      setPrintModalOpen: s.setPrintModalOpen,
      savePaperPrint: s.savePaperPrint,
      setSavePaperPrint: s.setSavePaperPrint,
      artifacts: s.artifacts,
      startPrompt: s.startPrompt,
    })),
  );

  const [printingPdf, setPrintingPdf] = useState(false);
  const sheetRefs = useRef<Record<SheetTab, HTMLDivElement | null>>({
    daily: null,
    travel: null,
    entertainment: null,
  });
  const printable = invoices.filter(
    (i) =>
      i.role !== "uninvoiced_expense" && (i.status === "confirmed" || i.status === "submitted"),
  );
  const byTab: Record<SheetTab, typeof invoices> = {
    daily: printable.filter((i) => i.category === "daily"),
    travel: printable.filter((i) => i.category === "travel"),
    entertainment: printable.filter((i) => i.category === "entertainment"),
  };
  const matched = byTab[sheetTab];
  const allTabs: SheetTab[] = ["daily", "travel", "entertainment"];
  const nonEmptyTabs = allTabs.filter((t) => byTab[t].length > 0);
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <>
      <Card
        padding={0}
        height="100%"
        elevation="low"
        className={previewMode === "sheet" && !printModalOpen ? "print-reset" : "no-print"}
      >
        <VStack
          height="100%"
          style={{ contain: "layout style paint" }}
          className={previewMode === "sheet" && !printModalOpen ? "print-reset" : "no-print"}
        >
          <VStack paddingInline={3} paddingBlock={2} className="no-print">
            <SegmentedControl
              label="工作区视图"
              size="sm"
              layout="fill"
              value={previewMode}
              onChange={(val) => setPreviewMode(val as "invoice" | "sheet")}
            >
              <SegmentedControlItem
                value="invoice"
                label="票据操作"
                icon={<FileText size={14} />}
              />
              <SegmentedControlItem
                value="sheet"
                label="贴票单与打印"
                icon={<Printer size={14} />}
              />
            </SegmentedControl>
          </VStack>

          <Divider />

          {previewMode === "invoice" ? (
            <VStack padding={4} isScrollable style={{ flex: 1 }} className="no-print">
              <InvoiceInspectorPanel />
            </VStack>
          ) : (
            <VStack style={{ flex: 1, minHeight: 0 }} className="print-reset">
              <HStack
                hAlign="between"
                vAlign="center"
                gap={2}
                wrap="wrap"
                paddingInline={3}
                paddingBlock={2}
                className="no-print"
              >
                <SegmentedControl
                  label="贴票单分类"
                  size="sm"
                  value={sheetTab}
                  onChange={(val) => setSheetTab(val as SheetTab)}
                >
                  <SegmentedControlItem value="daily" label="日常" />
                  <SegmentedControlItem value="travel" label="差旅" />
                  <SegmentedControlItem value="entertainment" label="招待" />
                </SegmentedControl>
                <HStack gap={1.5} vAlign="center">
                  <button
                    type="button"
                    onClick={() => setSavePaperPrint(!savePaperPrint)}
                    title={
                      savePaperPrint
                        ? "省纸模式已开启：半页电子发票每 2 张无损拼 1 张 A4（对折一刀切）"
                        : "省纸模式已关闭：每笔发票紧跟配套行程单，半页发票贴齐 A4 上半页"
                    }
                    className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                      savePaperPrint
                        ? "border-[var(--color-border-green)] bg-[var(--color-success-muted)] text-[var(--color-on-success-muted)]"
                        : "border-border bg-card text-secondary hover:bg-muted hover:text-primary"
                    }`}
                  >
                    <span>省纸</span>
                  </button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Eye size={13} />}
                    label="打印预览"
                    onClick={() => setPrintModalOpen(true)}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    isLoading={printingPdf}
                    icon={<Printer size={13} />}
                    label={nonEmptyTabs.length > 1 ? `全部打印(${printable.length})` : "打印成册"}
                    onClick={() => {
                      const tabsToPrint = nonEmptyTabs.length > 0 ? nonEmptyTabs : [sheetTab];
                      setPrintingPdf(true);
                      void printBookletSectionsPdf({
                        sections: tabsToPrint.map((t) => ({
                          invoiceIds: byTab[t].map((i) => i.id),
                          sheetElement: sheetRefs.current[t],
                        })),
                        includeOriginals: true,
                        savePaper: savePaperPrint,
                      }).finally(() => setPrintingPdf(false));
                    }}
                  />
                </HStack>
              </HStack>

              <Divider />

              <VStack padding={3} gap={3} isScrollable style={{ flex: 1 }} className="print-reset">
                <div className="w-full shrink-0 overflow-x-auto rounded-lg border border-border bg-white shadow-xs print-reset">
                  {allTabs.map((t) => (
                    <div
                      key={t}
                      ref={(el) => {
                        sheetRefs.current[t] = el;
                      }}
                      className={t === sheetTab ? "min-w-[520px] print-reset" : "hidden"}
                    >
                      <EditableReimbursementSheet tab={t} invoices={byTab[t]} config={config} />
                    </div>
                  ))}
                </div>
                <div className="w-full shrink-0 print-reset">
                  <OriginalAttachmentsPrintSection invoices={matched} layout="2up" compact />
                </div>
              </VStack>

              {(xlsxFile || zipFile) && (
                <>
                  <Divider />
                  <HStack
                    hAlign="between"
                    vAlign="center"
                    paddingInline={3}
                    paddingBlock={1.5}
                    className="no-print"
                  >
                    <Text type="supporting" color="secondary">
                      本批次归档导出
                    </Text>
                    <HStack gap={1}>
                      {xlsxFile && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Download size={13} />}
                          label="明细表"
                          href={xlsxFile.url}
                          target="_blank"
                        />
                      )}
                      {zipFile && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Download size={13} />}
                          label="归档包"
                          href={zipFile.url}
                          target="_blank"
                        />
                      )}
                    </HStack>
                  </HStack>
                </>
              )}
            </VStack>
          )}

          <StudioDeliveryBar
            onOpenApprovalPreview={() => {
              void startPrompt(
                "请结合公司飞书报销模板与我的报销记忆，把当前批次已确认票据自动拆单填报，并生成多单预览供我核对提交。",
              );
            }}
          />
        </VStack>
      </Card>

      <PrintPreviewModal />
    </>
  );
}
