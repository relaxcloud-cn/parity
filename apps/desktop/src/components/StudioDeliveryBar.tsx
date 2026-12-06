import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { AlertTriangle, Check, Send, Settings } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import { fmtCents, parseCents } from "./sheets/sheetFormat";

export function StudioDeliveryBar({
  onOpenApprovalPreview,
}: {
  onOpenApprovalPreview: () => void;
}) {
  const { invoices, desktopStatus, updateInvoiceStatus, setActiveNav, setFilter } =
    useWorkbenchStore(
      useShallow((s) => ({
        invoices: s.invoices,
        desktopStatus: s.desktopStatus,
        updateInvoiceStatus: s.updateInvoiceStatus,
        setActiveNav: s.setActiveNav,
        setFilter: s.setFilter,
      })),
    );
  const [marking, setMarking] = useState(false);

  const ready = invoices.filter((i) => i.status === "confirmed");
  const submittedCount = invoices.filter((i) => i.status === "submitted").length;
  const pendingRows = invoices.filter(
    (i) =>
      i.status === "pending" || i.status === "needs_input" || i.status === "duplicate_suspected",
  );
  const pendingCount = pendingRows.length;
  const pendingCents = pendingRows.reduce((sum, i) => sum + parseCents(i.amountYuan), 0);

  if (ready.length === 0) {
    if (invoices.length === 0) return null;
    return (
      <>
        <Divider />
        <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={2} gap={2}>
          <Text type="supporting" color="secondary">
            {pendingCount > 0
              ? `还有 ${pendingCount} 笔待核验，确认可报销后可发起审批`
              : `本批次 ${submittedCount} 笔票据已全部报销`}
          </Text>
          <Button
            size="sm"
            variant="secondary"
            isDisabled
            icon={<Send size={13} />}
            label="提交审批"
          />
        </HStack>
      </>
    );
  }

  const totalCents = ready.reduce((sum, i) => sum + parseCents(i.amountYuan), 0);
  const hasFeishuApproval = Boolean(desktopStatus?.hasFeishuApproval);

  const handleMarkSubmitted = async () => {
    setMarking(true);
    try {
      await updateInvoiceStatus(
        ready.map((i) => i.id),
        "submitted",
      );
    } finally {
      setMarking(false);
    }
  };

  return (
    <>
      <Divider />
      <VStack gap={2} paddingInline={4} paddingBlock={3}>
        {pendingCount > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning-muted px-2.5 py-1.5 text-[11.5px] text-warning">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate tabular-nums">
                另有 {pendingCount} 笔未确认（¥{fmtCents(pendingCents)}），未计入本次提交
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                setFilter(
                  pendingRows.some((i) => i.status === "pending" || i.status === "needs_input")
                    ? "pending"
                    : "duplicate",
                )
              }
              className="shrink-0 font-semibold underline-offset-2 hover:underline"
            >
              查看
            </button>
          </div>
        )}
        <HStack hAlign="between" vAlign="center">
          <Text type="supporting" color="secondary">
            本批次待报销 · {ready.length} 笔
          </Text>
          <Text type="label" weight="semibold" hasTabularNumbers>
            ¥{fmtCents(totalCents)}
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center">
          {hasFeishuApproval ? (
            <>
              <div className="min-w-0 flex-1">
                <Button
                  variant="primary"
                  size="sm"
                  width="100%"
                  icon={<Send size={14} />}
                  label="预览并提交飞书审批"
                  onClick={onOpenApprovalPreview}
                />
              </div>
              <div className="shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={marking}
                  icon={<Check size={14} />}
                  label="标记已报"
                  tooltip="若已在外部系统提单，直接标记本批次已报销并写入全局防重台账"
                  onClick={() => void handleMarkSubmitted()}
                />
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <Button
                  variant="primary"
                  size="sm"
                  width="100%"
                  isLoading={marking}
                  icon={<Check size={14} />}
                  label="标记本批次已报销"
                  onClick={() => void handleMarkSubmitted()}
                />
              </div>
              <div className="shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Settings size={14} />}
                  label="配置飞书审批"
                  onClick={() => setActiveNav("settings")}
                />
              </div>
            </>
          )}
        </HStack>
      </VStack>
    </>
  );
}
