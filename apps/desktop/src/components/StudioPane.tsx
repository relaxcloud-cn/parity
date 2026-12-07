import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Download, Eye, FileText, Maximize2, Minimize2, Printer } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { type SheetTab, useWorkbenchStore } from "../lib/useWorkbenchStore";
import { InvoiceInspectorPanel } from "./InvoiceInspectorPanel";
import { StudioDeliveryBar } from "./StudioDeliveryBar";
import { EditableReimbursementSheet } from "./sheets/EditableReimbursementSheet";
import { OriginalAttachmentsPrintSection } from "./sheets/OriginalAttachmentsPrintSection";
import { PrintPreviewModal } from "./sheets/PrintPreviewModal";

interface StudioPaneProps {
  rightExpanded?: boolean;
  onToggleRightExpand?: () => void;
}

export function StudioPane({ rightExpanded = false, onToggleRightExpand }: StudioPaneProps = {}) {
  const {
    invoices,
    config,
    previewMode,
    setPreviewMode,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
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
      artifacts: s.artifacts,
      startPrompt: s.startPrompt,
    })),
  );

  const matched = invoices.filter(
    (i) =>
      i.role !== "uninvoiced_expense" &&
      i.category === sheetTab &&
      (i.status === "confirmed" || i.status === "submitted"),
  );
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <>
      <Card padding={0} height="100%" elevation="low">
        <VStack
          height="100%"
          style={{ contain: "layout style paint" }}
          className={previewMode === "sheet" && !printModalOpen ? "print-reset" : "no-print"}
        >
          <HStack paddingInline={3} paddingBlock={2} gap={1.5} vAlign="center" className="no-print">
            <div className="min-w-0 flex-1">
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
            </div>
            {onToggleRightExpand && (
              <IconButton
                size="sm"
                variant="ghost"
                label={rightExpanded ? "还原右侧宽度" : "展开右侧面板"}
                tooltip={rightExpanded ? "还原默认宽度" : "展开右侧面板"}
                icon={rightExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                onClick={onToggleRightExpand}
              />
            )}
          </HStack>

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
                <HStack gap={1.5}>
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
                    icon={<Printer size={13} />}
                    label="打印成册"
                    onClick={() => window.print()}
                  />
                </HStack>
              </HStack>

              <Divider />

              <VStack padding={3} gap={3} isScrollable style={{ flex: 1 }} className="print-reset">
                <div className="w-full shrink-0 overflow-x-auto rounded-lg border border-border bg-white shadow-xs print-reset">
                  <div className="min-w-[520px] print-reset">
                    <EditableReimbursementSheet tab={sheetTab} invoices={matched} config={config} />
                  </div>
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
