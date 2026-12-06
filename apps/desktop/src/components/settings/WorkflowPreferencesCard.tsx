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
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-primary">{title}</div>
        <p className="mt-0.5 text-[11.5px] text-secondary">{description}</p>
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
      onNotice("error", err instanceof Error ? err.message : "保存流程偏好失败");
    } finally {
      setSaving(false);
    }
  };

  const locked = disabled || saving;

  return (
    <section className="rounded-[20px] border border-border bg-card p-5 shadow-xs">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
          <SlidersHorizontal className="h-4.5 w-4.5" />
        </span>
        <div>
          <h3 className="text-[14px] font-semibold text-primary">报销流程偏好</h3>
          <p className="text-[11.5px] text-secondary">
            按公司实际报销制度配置默认行为，实时同步至「下一步」建议、AG-UI 卡片与智能体能力
          </p>
        </div>
      </div>

      <div className="mt-4 divide-y divide-border">
        <ToggleRow
          title="启用飞书审批交付主路径"
          description={
            feishuConfigured
              ? "开启后核验完成优先引导拆单提交飞书审批；关闭后仅走本地贴票与归档，且不向智能体挂载飞书审批工具与技能。"
              : "当前尚未完成飞书连接（可在「飞书与收票邮箱」中按需配置）；未启用时默认不注册飞书审批工具与技能。"
          }
          checked={workflow.useFeishuApproval}
          disabled={locked}
          onChange={(v) =>
            void patch(
              { useFeishuApproval: v },
              v ? "已开启飞书审批交付路径" : "已切换为仅本地贴票与归档模式",
            )
          }
        />

        <ToggleRow
          title="需要打印纸质贴票单"
          description="若公司已全面电子化、无需打印 A4 贴票单，关闭后「下一步」与智能体回复将不再反复推荐打印。"
          checked={workflow.needPaperSheet}
          disabled={locked}
          onChange={(v) =>
            void patch(
              { needPaperSheet: v },
              v ? "已开启纸质贴票单建议" : "已切换为无纸化电子归档模式",
            )
          }
        />

        {workflow.needPaperSheet && (
          <div className="space-y-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12.5px] font-medium text-primary">默认打印拼版</div>
                <p className="mt-0.5 text-[11.5px] text-secondary">
                  导出或预览贴票单时的默认 A4 排版密度
                </p>
              </div>
              <SegmentedControl
                label="默认打印拼版"
                size="sm"
                value={workflow.defaultPrintLayout}
                onChange={(v) =>
                  void patch(
                    { defaultPrintLayout: v as "2-up" | "1-up" },
                    "已更新默认贴票单拼版方式",
                  )
                }
              >
                <SegmentedControlItem value="2-up" label="A4 每页两张" />
                <SegmentedControlItem value="1-up" label="A4 每页一张" />
              </SegmentedControl>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12.5px] font-medium text-primary">默认附票装订顺序</div>
                <p className="mt-0.5 text-[11.5px] text-secondary">
                  控制贴票汇总页与原始发票页的排列方式
                </p>
              </div>
              <SegmentedControl
                label="默认附票装订顺序"
                size="sm"
                value={workflow.defaultPrintInterleaved ? "interleaved" : "grouped"}
                onChange={(v) =>
                  void patch(
                    { defaultPrintInterleaved: v === "interleaved" },
                    "已更新默认附票装订顺序",
                  )
                }
              >
                <SegmentedControlItem value="interleaved" label="按单穿插附票" />
                <SegmentedControlItem value="grouped" label="先贴票单后附票" />
              </SegmentedControl>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="text-[12.5px] font-medium text-primary">外币收据默认折算口径</div>
            <p className="mt-0.5 text-[11.5px] text-secondary">
              海外酒店、航司或软件收据（有 Receipt）在汇率确认卡中的默认折算方式
            </p>
          </div>
          <SegmentedControl
            label="外币收据默认折算口径"
            size="sm"
            value={workflow.defaultFxMode}
            onChange={(v) =>
              void patch({ defaultFxMode: v as "rate" | "actual" }, "已更新外币收据默认折算口径")
            }
          >
            <SegmentedControlItem value="rate" label="按消费日参考汇率" />
            <SegmentedControlItem value="actual" label="按实付入账金额" />
          </SegmentedControl>
        </div>

        <ToggleRow
          title="启用「国内无票支出替票」功能"
          description="仅用于国内支付无正式发票、仅有付款记录时用合规国内发票冲抵；若公司严禁替票，关闭后将隐藏替票入口且不注册替票技能。"
          checked={workflow.enableSubstituteInvoices}
          disabled={locked}
          onChange={(v) =>
            void patch(
              { enableSubstituteInvoices: v },
              v ? "已启用国内无票支出替票功能" : "已关闭替票功能并隐藏相关入口",
            )
          }
        />
      </div>
    </section>
  );
}
