import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Download, FileSpreadsheet, Package, Paperclip, Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type SheetTab, useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { EditableReimbursementSheet } from "./EditableReimbursementSheet";
import {
  OriginalAttachmentsPrintSection,
  type PrintLayoutMode,
} from "./OriginalAttachmentsPrintSection";

const SHEET_TABS: { key: SheetTab; label: string; sheetName: string }[] = [
  { key: "daily", label: "日常费用", sheetName: "费用报销单" },
  { key: "travel", label: "差旅费用", sheetName: "差旅费报销表" },
  { key: "entertainment", label: "业务招待费", sheetName: "招待费申请表" },
];

export function PrintPreviewModal() {
  const {
    invoices,
    config,
    artifacts,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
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
      startPrompt: s.startPrompt,
    })),
  );
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [layout, setLayout] = useState<PrintLayoutMode>("2up");
  const [attachmentPages, setAttachmentPages] = useState(0);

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
  const matched = invoices.filter(
    (i) => i.category === sheetTab && (i.status === "confirmed" || i.status === "submitted"),
  );
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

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
            <SegmentedControl
              label="拼版模式"
              value={layout}
              onChange={(v) => setLayout(v as PrintLayoutMode)}
              size="sm"
            >
              <SegmentedControlItem value="2up" label="每页两张" />
              <SegmentedControlItem value="1up" label="每页一张" />
            </SegmentedControl>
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
          <Button
            variant="primary"
            size="sm"
            label={includeOriginals ? "打印成册" : "仅打报销单"}
            icon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => window.print()}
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
        <div className="paper-sheet print-reset mx-auto max-w-[794px] rounded-xl border border-border bg-white text-black shadow-lg">
          <EditableReimbursementSheet tab={sheetTab} invoices={matched} config={config} />
        </div>
        {includeOriginals && (
          <OriginalAttachmentsPrintSection
            invoices={matched}
            layout={layout}
            onPageCountChange={setAttachmentPages}
          />
        )}
      </div>
    </div>
  );
}
