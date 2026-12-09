import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { ArrowRightCircle, ChevronDown, ChevronRight, PlusCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { InvoiceRow } from "../../types/agui";
import { fmtCents } from "../sheets/sheetFormat";

function shortBatchLabel(title: string): string {
  return title.length > 12 ? `${title.slice(0, 12)}…` : title;
}

export function InboxDuplicatesSection({
  rows,
  expanded,
  onToggle,
  renderRow,
}: {
  rows: InvoiceRow[];
  expanded: boolean;
  onToggle: () => void;
  renderRow: (row: InvoiceRow) => ReactNode;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="pt-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11.5px] text-secondary transition-colors hover:bg-muted hover:text-primary"
      >
        <span className="inline-flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          已重复（{rows.length} 份）
        </span>
        <span>{expanded ? "收起" : "展开核对"}</span>
      </button>
      {expanded && <div className="mt-1.5 space-y-2">{rows.map(renderRow)}</div>}
    </div>
  );
}

export function InboxFooterBar({
  selectedCount,
  chosenCount,
  chosenCents,
  unitLabel,
  activeBatchTitle,
  promoting,
  onImportCurrent,
  onCreateNewBatch,
}: {
  selectedCount: number;
  chosenCount: number;
  chosenCents: number;
  unitLabel: string;
  activeBatchTitle: string | null;
  promoting: boolean;
  onImportCurrent: () => void;
  onCreateNewBatch: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-4 py-3">
      <div>
        <div className="text-[11px] text-secondary">
          {selectedCount > 0
            ? `已选 ${chosenCount} ${unitLabel}`
            : `共 ${chosenCount} ${unitLabel}`}
        </div>
        <div className="tabular-nums text-[15px] font-bold text-primary">
          ¥{fmtCents(chosenCents)}
        </div>
      </div>
      <HStack gap={2}>
        {activeBatchTitle && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={chosenCount === 0 || promoting}
            icon={<ArrowRightCircle size={14} />}
            label={`移入「${shortBatchLabel(activeBatchTitle)}」`}
            onClick={onImportCurrent}
          />
        )}
        <Button
          size="sm"
          variant="primary"
          isLoading={promoting}
          isDisabled={chosenCount === 0}
          icon={<PlusCircle size={14} />}
          label="发起新批次"
          onClick={onCreateNewBatch}
        />
      </HStack>
    </div>
  );
}
