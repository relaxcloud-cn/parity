import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { updateSettings } from "../../lib/settingsApi";
import type { WorkflowPreferences } from "../../types/agui";
import type { SettingsPayload } from "../../types/settings";

interface WorkflowPreferencesCardProps {
  workflow: WorkflowPreferences;
  feishuConfigured: boolean;
  disabled: boolean;
  onUpdated: (payload: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function ToggleRow({
  title,
  badge,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  badge?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-[12.5px] font-medium text-primary">{title}</span>
        {badge && (
          <span className="rounded-full bg-card px-2 py-0.5 text-[10.5px] text-secondary">
            {badge}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? "bg-accent-bg" : "bg-border"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </button>
    </div>
  );
}

export function WorkflowPreferencesCard({
  workflow,
  feishuConfigured,
  disabled,
  onUpdated,
  onNotice,
}: WorkflowPreferencesCardProps) {
  const [saving, setSaving] = useState(false);

  const patch = async (partial: Partial<WorkflowPreferences>, successMsg: string) => {
    setSaving(true);
    try {
      const updated = await updateSettings({ workflow: partial });
      onUpdated(updated);
      onNotice("success", successMsg);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const locked = disabled || saving;

  return (
    <Card padding={4}>
      <VStack gap={4}>
        <HStack align="center" gap={2}>
          <SlidersHorizontal className="h-4 w-4 text-accent" />
          <Text size="base" weight="semibold">
            报销流程偏好
          </Text>
        </HStack>

        <VStack gap={1.5}>
          <Text size="xsm" weight="medium" color="secondary">
            审批与单据输出
          </Text>
          <div className="divide-y divide-border rounded-xl border border-border bg-muted/40">
            <ToggleRow
              title="飞书审批流转"
              {...(!feishuConfigured ? { badge: "未接入" } : {})}
              checked={workflow.useFeishuApproval}
              disabled={locked}
              onChange={(v) =>
                void patch(
                  { useFeishuApproval: v },
                  v ? "已启用飞书审批流转" : "已切换为本地归档模式",
                )
              }
            />

            <ToggleRow
              title="纸质粘贴单输出"
              checked={workflow.needPaperSheet}
              disabled={locked}
              onChange={(v) =>
                void patch({ needPaperSheet: v }, v ? "已启用纸质粘贴单输出" : "已切换为无纸化归档")
              }
            />

            {workflow.needPaperSheet && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="text-[12.5px] text-secondary">拼版规格</span>
                  <SegmentedControl
                    label="拼版规格"
                    size="sm"
                    value={workflow.defaultPrintLayout}
                    onChange={(v) =>
                      void patch({ defaultPrintLayout: v as "2-up" | "1-up" }, "已更新拼版规格")
                    }
                  >
                    <SegmentedControlItem value="2-up" label="A4 双联" />
                    <SegmentedControlItem value="1-up" label="A4 单联" />
                  </SegmentedControl>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="text-[12.5px] text-secondary">装订顺序</span>
                  <SegmentedControl
                    label="装订顺序"
                    size="sm"
                    value={workflow.defaultPrintInterleaved ? "interleaved" : "grouped"}
                    onChange={(v) =>
                      void patch({ defaultPrintInterleaved: v === "interleaved" }, "已更新装订顺序")
                    }
                  >
                    <SegmentedControlItem value="interleaved" label="逐单附票" />
                    <SegmentedControlItem value="grouped" label="单票分离" />
                  </SegmentedControl>
                </div>
              </>
            )}
          </div>
        </VStack>

        <VStack gap={1.5}>
          <Text size="xsm" weight="medium" color="secondary">
            核算与合规口径
          </Text>
          <div className="divide-y divide-border rounded-xl border border-border bg-muted/40">
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
              <span className="text-[12.5px] font-medium text-primary">外币折算口径</span>
              <SegmentedControl
                label="外币折算口径"
                size="sm"
                value={workflow.defaultFxMode}
                onChange={(v) =>
                  void patch({ defaultFxMode: v as "rate" | "actual" }, "已更新外币折算口径")
                }
              >
                <SegmentedControlItem value="rate" label="交易日参考汇率" />
                <SegmentedControlItem value="actual" label="实付入账额" />
              </SegmentedControl>
            </div>

            <ToggleRow
              title="无票支出替票冲抵"
              checked={workflow.enableSubstituteInvoices}
              disabled={locked}
              onChange={(v) =>
                void patch(
                  { enableSubstituteInvoices: v },
                  v ? "已启用无票支出替票冲抵" : "已关闭替票冲抵",
                )
              }
            />
          </div>
        </VStack>
      </VStack>
    </Card>
  );
}
