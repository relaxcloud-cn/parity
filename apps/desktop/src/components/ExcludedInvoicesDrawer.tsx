import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { memo, useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow } from "../types/agui";

interface Props {
  items: InvoiceRow[];
  onSelect: (id: string) => void;
  onRestore: (id: string) => void;
}

export const ExcludedInvoicesDrawer = memo(function ExcludedInvoicesDrawer({
  items,
  onSelect,
  onRestore,
}: Props) {
  const [open, setOpen] = useState(false);
  const selectedId = useWorkbenchStore((s) => (open ? s.selectedInvoiceId : null));
  if (items.length === 0) return null;

  return (
    <div className="mt-2 border-t border-border pt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-muted"
      >
        <HStack align="center" gap={1.5}>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-secondary" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-secondary" />
          )}
          <Text size="xsm" weight="medium" color="secondary">
            已排除重复（{items.length} 份）
          </Text>
        </HStack>
        <Text size="xsm" color="secondary">
          {open ? "收起" : "展开核对"}
        </Text>
      </button>

      {open && (
        <VStack gap={1.5} className="mt-1.5">
          {items.map((row) => {
            const selected = row.id === selectedId;
            return (
              <Card
                key={row.id}
                padding={2}
                variant={selected ? "default" : "muted"}
                elevation="none"
                style={
                  selected
                    ? {
                        backgroundColor: "var(--color-accent-muted)",
                        boxShadow: "inset 0 0 0 1.5px var(--color-accent)",
                      }
                    : undefined
                }
              >
                <div className="group space-y-1">
                  <button
                    type="button"
                    onClick={() => onSelect(row.id)}
                    className="w-full text-left"
                  >
                    <HStack justify="between" align="center" gap={2}>
                      <span className="truncate line-through">
                        <Text size="xsm" color="secondary">
                          {row.vendor}
                        </Text>
                      </span>
                      <span className="shrink-0 tabular-nums line-through">
                        <Text size="xsm" color="secondary">
                          ¥{row.amountYuan}
                        </Text>
                      </span>
                    </HStack>
                    <div className="mt-0.5 truncate">
                      <Text size="xsm" color="secondary">
                        {row.description}
                      </Text>
                    </div>
                  </button>
                  <HStack justify="between" align="center">
                    <Text size="xsm" color="secondary">
                      {row.serviceDate}
                    </Text>
                    <Button
                      variant="ghost"
                      size="sm"
                      label="恢复报销"
                      icon={<RotateCcw className="h-3 w-3" />}
                      onClick={() => onRestore(row.id)}
                    />
                  </HStack>
                </div>
              </Card>
            );
          })}
        </VStack>
      )}
    </div>
  );
});
