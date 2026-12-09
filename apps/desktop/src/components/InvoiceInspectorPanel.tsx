import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Check, Eye, Save } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { reopenFeishuApproval } from "../lib/approvalApi";
import { COMMON_EXPENSE_TYPES } from "../lib/expenseTypeUtils";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";
import { CloudInvoiceReplaceBanner } from "./CloudInvoiceReplaceBanner";

function isInspectorDirty(
  current: InvoiceRow,
  expenseType: string,
  projectName: string,
  description: string,
): boolean {
  return (
    expenseType.trim() !== (current.expenseType ?? "") ||
    projectName.trim() !== (current.projectName ?? "") ||
    description.trim() !== current.description
  );
}

function applyInspectorStatusChange(
  current: InvoiceRow,
  nextStatus: InvoiceStatus,
  hydrateFromBackend: () => Promise<void>,
  patchInvoice: (patch: { id: string; status: InvoiceStatus }) => Promise<void>,
) {
  if (nextStatus === current.status) return;
  if (current.status === "submitted") {
    void reopenFeishuApproval({
      invoiceIds: [current.id],
      cancelRemote: true,
    }).then(() =>
      nextStatus === "confirmed"
        ? hydrateFromBackend()
        : patchInvoice({ id: current.id, status: nextStatus }),
    );
    return;
  }
  void patchInvoice({ id: current.id, status: nextStatus });
}

function ExpenseTypeField({
  value,
  onChange,
  onBlur,
  onQuickPick,
}: {
  value: string;
  onChange: (val: string) => void;
  onBlur: () => void;
  onQuickPick: (val: string) => void;
}) {
  return (
    <VStack gap={1.5}>
      <TextInput
        label="费用类型"
        size="sm"
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        placeholder="如：交通费 / 技术研发费 / 办公费"
      />
      <div className="flex flex-wrap gap-1">
        {COMMON_EXPENSE_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onQuickPick(t)}
            className={`transition-colors rounded-full px-2 py-0.5 text-[11px] ${
              value.trim() === t
                ? "bg-accent-muted font-medium text-accent"
                : "border border-border bg-card text-secondary hover:border-accent/50 hover:text-primary"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
    </VStack>
  );
}

export function InvoiceInspectorPanel() {
  const current = useWorkbenchStore((s) => {
    if (s.selectedInvoiceId) {
      const hit = s.invoices.find((i) => i.id === s.selectedInvoiceId);
      if (hit) return hit;
    }
    return s.invoices.find((i) => i.status !== "skipped_duplicate");
  });
  if (!current) {
    return (
      <EmptyState
        isCompact
        title="未选择票据"
        description="点击左侧票据清单中的任意发票，即可在此查看原件、归类与编辑。"
      />
    );
  }
  return <InvoiceInspectorBody current={current} />;
}

function InvoiceInspectorHeader({
  current,
  savedFlash,
  onOpenOriginal,
}: {
  current: InvoiceRow;
  savedFlash: boolean;
  onOpenOriginal: () => void;
}) {
  return (
    <VStack gap={2}>
      <HStack hAlign="between" vAlign="start" gap={2}>
        <VStack gap={1}>
          <Text type="supporting" color="secondary" maxLines={1}>
            {current.vendor}
          </Text>
          <HStack vAlign="center" gap={2}>
            <Heading level={3} weight="semibold">
              <Text type="inherit" hasTabularNumbers>
                ¥{current.amountYuan}
              </Text>
            </Heading>
            {savedFlash && <Badge variant="success" label="已保存" icon={<Check size={12} />} />}
          </HStack>
        </VStack>
        <Button
          size="sm"
          variant="secondary"
          label="原件"
          icon={<Eye size={14} />}
          onClick={onOpenOriginal}
        />
      </HStack>

      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {current.serviceDate}
        </Text>
        {current.invoiceNumber && (
          <Text type="code" color="secondary">
            #{current.invoiceNumber}
          </Text>
        )}
        {current.hasItinerary && <Badge variant="success" label="含行程单" />}
        {(current.extraAttachmentCount ?? 0) > 0 && (
          <Badge variant="info" label={`含 ${current.extraAttachmentCount} 份补充附件`} />
        )}
      </HStack>
    </VStack>
  );
}

function InvoiceInspectorBody({ current }: { current: InvoiceRow }) {
  const { updateInvoice, openOriginalPreview, hydrateFromBackend } = useWorkbenchStore(
    useShallow((s) => ({
      updateInvoice: s.updateInvoice,
      openOriginalPreview: s.openOriginalPreview,
      hydrateFromBackend: s.hydrateFromBackend,
    })),
  );
  const curKey = `${current.id}|${current.expenseType ?? ""}|${current.projectName ?? ""}|${current.description}`;
  const [prevKey, setPrevKey] = useState(curKey);
  const [expenseType, setExpenseType] = useState(current.expenseType ?? "");
  const [projectName, setProjectName] = useState(current.projectName ?? "");
  const [description, setDescription] = useState(current.description);
  const [savedFlash, setSavedFlash] = useState(false);

  if (curKey !== prevKey) {
    setPrevKey(curKey);
    setExpenseType(current.expenseType ?? "");
    setProjectName(current.projectName ?? "");
    setDescription(current.description);
    setSavedFlash(false);
  }

  const dirty = isInspectorDirty(current, expenseType, projectName, description);

  const patchInvoice = async (patch: Parameters<typeof updateInvoice>[0]) => {
    const ok = await updateInvoice(patch);
    if (ok) {
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1600);
    }
  };

  const handleSaveText = () =>
    patchInvoice({
      id: current.id,
      expenseType: expenseType.trim(),
      projectName: projectName.trim(),
      description: description.trim(),
    });

  const isSubmitted = current.status === "submitted";

  const handleStatusChange = (val: string) =>
    applyInspectorStatusChange(current, val as InvoiceStatus, hydrateFromBackend, patchInvoice);

  return (
    <VStack gap={4}>
      <InvoiceInspectorHeader
        current={current}
        savedFlash={savedFlash}
        onOpenOriginal={() => openOriginalPreview(current.id)}
      />

      <Divider />

      <CloudInvoiceReplaceBanner row={current} />

      <VStack gap={3}>
        <VStack gap={1.5}>
          <HStack hAlign="between" vAlign="center">
            <Text type="label" color="secondary">
              报销分类
            </Text>
            {current.category === "needs_review" && <Badge variant="warning" label="待归类" />}
          </HStack>
          <SegmentedControl
            label="报销分类"
            size="sm"
            layout="fill"
            value={current.category}
            onChange={(val) =>
              void patchInvoice({
                id: current.id,
                category: val as InvoiceCategory,
              })
            }
          >
            <SegmentedControlItem value="daily" label="日常" />
            <SegmentedControlItem value="travel" label="差旅" />
            <SegmentedControlItem value="entertainment" label="招待" />
          </SegmentedControl>
        </VStack>

        <VStack gap={1.5}>
          <Text type="label" color="secondary">
            核验状态
          </Text>
          <SegmentedControl
            label="核验状态"
            size="sm"
            layout="fill"
            value={current.status}
            onChange={handleStatusChange}
          >
            <SegmentedControlItem value="confirmed" label="可报销" />
            <SegmentedControlItem value="pending" label="待核验" />
            <SegmentedControlItem value="skipped_duplicate" label="排除" />
            {isSubmitted && <SegmentedControlItem value="submitted" label="已提交" />}
          </SegmentedControl>
        </VStack>

        <ExpenseTypeField
          value={expenseType}
          onChange={setExpenseType}
          onBlur={() => {
            if (dirty) void handleSaveText();
          }}
          onQuickPick={(val) => {
            setExpenseType(val);
            void patchInvoice({ id: current.id, expenseType: val });
          }}
        />

        <TextInput
          label="归属项目 / 客户"
          size="sm"
          value={projectName}
          onChange={(val) => setProjectName(val)}
          onBlur={() => {
            if (dirty) void handleSaveText();
          }}
          placeholder="如：通用出差 / XX项目 / XX客户"
        />

        <TextArea
          label="详细用途"
          size="sm"
          rows={4}
          value={description}
          onChange={(val) => setDescription(val)}
          onBlur={() => {
            if (dirty) void handleSaveText();
          }}
          placeholder="写清具体事项、日期与笔数"
        />

        {dirty && (
          <Button
            variant="primary"
            size="sm"
            width="100%"
            label="保存修改"
            icon={<Save size={14} />}
            onClick={() => void handleSaveText()}
          />
        )}

        <Divider />

        <HStack hAlign="between" vAlign="center" gap={2}>
          <Text type="label" color="secondary">
            票据类型
          </Text>
          <SegmentedControl
            label="票据类型"
            size="sm"
            value={current.role ?? "normal"}
            onChange={(val) => void patchInvoice({ id: current.id, role: val as InvoiceRole })}
          >
            <SegmentedControlItem value="normal" label="正常" />
            <SegmentedControlItem value="substitute" label="替票" />
            <SegmentedControlItem value="uninvoiced_expense" label="无票" />
          </SegmentedControl>
        </HStack>
      </VStack>
    </VStack>
  );
}
