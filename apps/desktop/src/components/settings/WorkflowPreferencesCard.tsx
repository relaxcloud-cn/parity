import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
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
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-4">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-primary">{title}</div>
        <p className="mt-1 text-[12px] text-secondary">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? "bg-accent-bg" : "bg-black/15"
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-[19px]" : "translate-x-[3px]"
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
    <div className="space-y-4">
      <section className="rounded-[20px] border border-border bg-card p-6 shadow-xs">
        <div className="flex items-center gap-3 pb-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
            <SlidersHorizontal className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-primary">
              报销流程偏好
            </h3>
            <p className="mt-0.5 text-[12px] text-secondary">配置审批流转、单据输出与核算口径</p>
          </div>
        </div>

        <div className="border-t border-border pt-2">
          <div className="pt-2 text-[11px] font-medium tracking-[0.02em] text-secondary">
            审批与单据输出
          </div>

          <div className="divide-y divide-border">
            <ToggleRow
              title="飞书审批流转"
              description={
                feishuConfigured
                  ? "核验完成后优先发起飞书报销审批"
                  : "尚未配置飞书审批，当前采用本地归档模式"
              }
              checked={workflow.useFeishuApproval}
              disabled={locked}
              onChange={(v) =>
                void patch(
                  { useFeishuApproval: v },
                  v ? "已启用飞书审批流转" : "已切换为本地归档模式",
                )
              }
            />

            <div className="pb-4">
              <ToggleRow
                title="纸质粘贴单输出"
                description="启用 A4 报销粘贴单预览与打印流程"
                checked={workflow.needPaperSheet}
                disabled={locked}
                onChange={(v) =>
                  void patch(
                    { needPaperSheet: v },
                    v ? "已启用纸质粘贴单输出" : "已切换为无纸化归档",
                  )
                }
              />

              {workflow.needPaperSheet && (
                <div className="space-y-3 rounded-2xl border border-border/70 bg-muted/50 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-primary">拼版规格</div>
                      <p className="mt-0.5 text-[11.5px] text-secondary">A4 粘贴单默认排版密度</p>
                    </div>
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

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-primary">装订顺序</div>
                      <p className="mt-0.5 text-[11.5px] text-secondary">
                        粘贴汇总页与附票排列方式
                      </p>
                    </div>
                    <SegmentedControl
                      label="装订顺序"
                      size="sm"
                      value={workflow.defaultPrintInterleaved ? "interleaved" : "grouped"}
                      onChange={(v) =>
                        void patch(
                          { defaultPrintInterleaved: v === "interleaved" },
                          "已更新装订顺序",
                        )
                      }
                    >
                      <SegmentedControlItem value="interleaved" label="逐单附票" />
                      <SegmentedControlItem value="grouped" label="单票分离" />
                    </SegmentedControl>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-[20px] border border-border bg-card px-6 py-4 shadow-xs">
        <div className="pb-1 text-[11px] font-medium tracking-[0.02em] text-secondary">
          核算与合规口径
        </div>

        <div className="divide-y divide-border">
          <div className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-primary">外币折算口径</div>
              <p className="mt-1 text-[12px] text-secondary">境外收据默认人民币折算基准</p>
            </div>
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
            description="允许国内无票支付凭证以合规发票冲抵"
            checked={workflow.enableSubstituteInvoices}
            disabled={locked}
            onChange={(v) =>
              void patch(
                { enableSubstituteInvoices: v },
                v ? "已启用无票支出替票冲抵" : "已禁用替票冲抵",
              )
            }
          />
        </div>
      </section>
    </div>
  );
}
