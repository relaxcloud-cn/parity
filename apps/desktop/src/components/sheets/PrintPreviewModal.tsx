import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Download, FileSpreadsheet, Package, Paperclip, Printer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { printBookletPdf, printBookletSectionsPdf } from "../../lib/printBooklet";
import { type SheetTab, useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { EditableReimbursementSheet } from "./EditableReimbursementSheet";
import { OriginalAttachmentsPrintSection } from "./OriginalAttachmentsPrintSection";

const SHEET_TABS: { key: SheetTab; label: string; sheetName: string }[] = [
  { key: "daily", label: "日常费用", sheetName: "费用报销单" },
  { key: "travel", label: "差旅费用", sheetName: "差旅费报销表" },
  { key: "entertainment", label: "业务招待费", sheetName: "招待费申请表" },
];

function SavePaperToggle({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={
        enabled
          ? "省纸模式已开启：半页电子发票每 2 张无损拼 1 张 A4（对折一刀切）"
          : "省纸模式已关闭：每笔发票紧跟配套行程单，半页发票贴齐 A4 上半页"
      }
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition-colors ${
        enabled
          ? "border-[var(--color-border-green)] bg-[var(--color-success-muted)] text-[var(--color-on-success-muted)]"
          : "border-border bg-card text-secondary hover:bg-muted hover:text-primary"
      }`}
    >
      <span>省纸模式：{enabled ? "开" : "关"}</span>
    </button>
  );
}

function getPrintButtonLabel(
  multiCat: boolean,
  totalCount: number,
  includeOriginals: boolean,
): string {
  if (multiCat) return `全部打印（${totalCount}笔）`;
  return includeOriginals ? "打印成册" : "仅打报销单";
}

export function PrintPreviewModal() {
  const {
    invoices,
    config,
    artifacts,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
    savePaperPrint,
    setSavePaperPrint,
    startPrompt,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      config: s.config,
      artifacts: s.artifacts,
      sheetTab: s.sheetTab,
      setSheetTab: s.setSheetTab,
      printModalOpen: s.printModalOpen,
      setPrintModalOpen: s.setPrintModalOpen,
      savePaperPrint: s.savePaperPrint,
      setSavePaperPrint: s.setSavePaperPrint,
      startPrompt: s.startPrompt,
    })),
  );
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [attachmentPages, setAttachmentPages] = useState(0);
  const [printingPdf, setPrintingPdf] = useState(false);
  const sheetRefs = useRef<Record<SheetTab, HTMLDivElement | null>>({
    daily: null,
    travel: null,
    entertainment: null,
  });

  useEffect(() => {
    if (!printModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPrintModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [printModalOpen, setPrintModalOpen]);

  if (!printModalOpen) return null;

  const activeMeta = SHEET_TABS.find((t) => t.key === sheetTab) ?? SHEET_TABS[0];
  const printableInvoices = invoices.filter(
    (i) =>
      i.role !== "uninvoiced_expense" && (i.status === "confirmed" || i.status === "submitted"),
  );
  const byTab: Record<SheetTab, typeof invoices> = {
    daily: printableInvoices.filter((i) => i.category === "daily"),
    travel: printableInvoices.filter((i) => i.category === "travel"),
    entertainment: printableInvoices.filter((i) => i.category === "entertainment"),
  };
  const matched = byTab[sheetTab];
  const nonEmptyTabs = SHEET_TABS.filter((t) => byTab[t.key].length > 0);
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  const handlePrintAll = () => {
    const sections = nonEmptyTabs.map((t) => ({
      invoiceIds: byTab[t.key].map((i) => i.id),
      sheetElement: sheetRefs.current[t.key],
    }));
    if (sections.length === 0) return;
    setPrintingPdf(true);
    void printBookletSectionsPdf({
      sections,
      includeOriginals,
      savePaper: savePaperPrint,
    }).finally(() => setPrintingPdf(false));
  };

  return (
    <div className="print-reset fixed inset-0 z-50 flex flex-col bg-overlay backdrop-blur-xs">
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-surface px-5 py-2.5">
        <HStack wrap="wrap" align="center" gap={2}>
          <SegmentedControl
            label="贴票单类型"
            value={sheetTab}
            onChange={(v) => setSheetTab(v as SheetTab)}
            size="sm"
          >
            {SHEET_TABS.map((t) => (
              <SegmentedControlItem key={t.key} value={t.key} label={t.label} />
            ))}
          </SegmentedControl>

          <Button
            variant={includeOriginals ? "primary" : "secondary"}
            size="sm"
            label={`附带原始发票${includeOriginals && attachmentPages > 0 ? ` (${attachmentPages}联)` : ""}`}
            icon={<Paperclip className="h-3.5 w-3.5" />}
            onClick={() => setIncludeOriginals((v) => !v)}
          />

          {includeOriginals && (
            <SavePaperToggle
              enabled={savePaperPrint}
              onToggle={() => setSavePaperPrint(!savePaperPrint)}
            />
          )}

          <span className="hidden xl:inline">
            <Text size="xsm" color="secondary">
              {activeMeta?.sheetName} · 点击单元格可直接编辑
            </Text>
          </span>
        </HStack>

        <HStack align="center" gap={2}>
          {xlsxFile && (
            <Button
              variant="secondary"
              size="sm"
              label="明细表"
              icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
              href={xlsxFile.url}
            />
          )}
          {zipFile && (
            <Button
              variant="secondary"
              size="sm"
              label="归档包"
              icon={<Package className="h-3.5 w-3.5" />}
              href={zipFile.url}
            />
          )}
          {!xlsxFile && !zipFile && (
            <Button
              variant="secondary"
              size="sm"
              label="生成归档包"
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => {
                setPrintModalOpen(false);
                void startPrompt("为当前可报销票据导出报销明细汇总表与票据归档包");
              }}
            />
          )}
          {nonEmptyTabs.length > 1 && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={printingPdf}
              label={`仅打${activeMeta?.label ?? "当前类"}`}
              onClick={() => {
                setPrintingPdf(true);
                void printBookletPdf({
                  invoiceIds: matched.map((i) => i.id),
                  sheetElement: sheetRefs.current[sheetTab],
                  includeOriginals,
                  savePaper: savePaperPrint,
                }).finally(() => setPrintingPdf(false));
              }}
            />
          )}
          <Button
            variant="primary"
            size="sm"
            isLoading={printingPdf}
            label={getPrintButtonLabel(
              nonEmptyTabs.length > 1,
              printableInvoices.length,
              includeOriginals,
            )}
            icon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => {
              if (nonEmptyTabs.length > 1) {
                handlePrintAll();
                return;
              }
              setPrintingPdf(true);
              void printBookletPdf({
                invoiceIds: matched.map((i) => i.id),
                sheetElement: sheetRefs.current[sheetTab],
                includeOriginals,
                savePaper: savePaperPrint,
              }).finally(() => setPrintingPdf(false));
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            label="关闭"
            icon={<X className="h-4 w-4" />}
            onClick={() => setPrintModalOpen(false)}
          />
        </HStack>
      </div>

      <div className="print-reset flex-1 overflow-auto bg-muted p-6">
        {SHEET_TABS.map((t) => (
          <div
            key={t.key}
            ref={(el) => {
              sheetRefs.current[t.key] = el;
            }}
            className={
              t.key === sheetTab
                ? "paper-sheet print-reset mx-auto max-w-[794px] rounded-xl border border-border bg-white text-black shadow-lg"
                : "hidden"
            }
          >
            <EditableReimbursementSheet tab={t.key} invoices={byTab[t.key]} config={config} />
          </div>
        ))}
        {includeOriginals && (
          <OriginalAttachmentsPrintSection
            invoices={matched}
            layout={savePaperPrint ? "2up" : "1up"}
            onPageCountChange={setAttachmentPages}
          />
        )}
      </div>
    </div>
  );
}
