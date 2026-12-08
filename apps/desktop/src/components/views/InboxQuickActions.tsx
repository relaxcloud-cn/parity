import { BarChart3, FilePlus2, Link2, Mail, Paperclip, ShieldAlert, Sparkles } from "lucide-react";
import type { ComponentType } from "react";
import type { InvoiceRow } from "../../types/agui";

export interface InboxQuickAction {
  id: string;
  label: string;
  desc: string;
  icon: ComponentType<{ className?: string }>;
  badge?: string;
  kind: "prompt" | "upload" | "upload_proof" | "focus_link";
  prompt?: string;
}

export function buildInboxQuickActions(
  invoices: InvoiceRow[],
  hasMail: boolean,
): InboxQuickAction[] {
  const pending = invoices.filter(
    (r) => r.status === "pending" || r.status === "needs_input",
  ).length;
  const dup = invoices.filter((r) => r.status === "duplicate_suspected").length;

  if (invoices.length === 0) {
    const emptyActions: InboxQuickAction[] = [
      {
        id: "upload",
        label: "上传票据 / 截图 / 二维码",
        desc: "支持 PDF / OFD / 付款截图 / 开票二维码，自动解码防重",
        icon: FilePlus2,
        kind: "upload",
      },
      {
        id: "link",
        label: "粘贴电子发票链接",
        desc: "自动下载诺诺/百望等电子票原件",
        icon: Link2,
        kind: "focus_link",
      },
    ];
    if (hasMail) {
      emptyActions.splice(1, 0, {
        id: "sync_mail",
        label: "拉取近 30 天邮箱发票",
        desc: "自动扫描 12306、滴滴与海外订阅账单入夹",
        icon: Mail,
        kind: "prompt",
        prompt: "帮我扫描近 30 天邮箱中的发票与海外收据，解析并去重后存入待报销票夹",
      });
    }
    return emptyActions;
  }

  const actions: InboxQuickAction[] = [
    {
      id: "audit",
      label: "核查缺件与重复",
      desc: "排查缺行程单、缺付款截图及历史重复",
      icon: ShieldAlert,
      ...(pending + dup > 0 ? { badge: `${pending + dup}` } : {}),
      kind: "prompt",
      prompt: "帮我全面核查待报销票夹：列出缺少行程单、缺少付款截图、信息不全或疑似重复的票据",
    },
    {
      id: "proof",
      label: "补传付款截图 / 行程单",
      desc: "上传后自动匹配并挂到对应票据",
      icon: Paperclip,
      kind: "upload_proof",
    },
    {
      id: "classify",
      label: "按习惯自动归类补摘要",
      desc: "结合报销记忆补全项目与规范事由",
      icon: Sparkles,
      kind: "prompt",
      prompt: "请对照我的报销记忆，帮我把票夹里尚未归类或摘要不规范的票据批量整理完善",
    },
    {
      id: "summary",
      label: "按月汇总待报金额",
      desc: "盘点各月与各类费用，便于发起批次",
      icon: BarChart3,
      kind: "prompt",
      prompt: "按消费月份和费用类型汇总当前待报销票夹的金额与张数，告诉我哪些已就绪可发起报销",
    },
  ];
  if (hasMail) {
    actions.push({
      id: "sync_mail",
      label: "增量同步邮箱新票",
      desc: "拉取近期邮箱新发票入夹",
      icon: Mail,
      kind: "prompt",
      prompt: "增量扫描近 30 天邮箱中的新发票或海外收据，去重后存入待报销票夹",
    });
  }
  return actions;
}

export function InboxQuickActionsPanel({
  actions,
  compact,
  disabled,
  onTrigger,
}: {
  actions: InboxQuickAction[];
  compact: boolean;
  disabled: boolean;
  onTrigger: (action: InboxQuickAction) => void;
}) {
  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5 border-t border-border/60 bg-muted/30 px-3 py-2">
        {actions.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.id}
              type="button"
              disabled={disabled}
              onClick={() => onTrigger(act)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-secondary transition-colors hover:border-accent/50 hover:text-primary disabled:opacity-50"
            >
              <Icon className="h-3 w-3 text-accent" />
              <span>{act.label}</span>
              {act.badge && (
                <span className="rounded-full bg-[var(--color-accent-muted)] px-1 text-[10px] font-semibold text-accent">
                  {act.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
      {actions.map((act) => {
        const Icon = act.icon;
        return (
          <button
            key={act.id}
            type="button"
            disabled={disabled}
            onClick={() => onTrigger(act)}
            className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-accent/50 hover:bg-muted/50 disabled:opacity-50"
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent-muted)] text-accent">
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-primary">
                <span className="truncate">{act.label}</span>
                {act.badge && (
                  <span className="rounded-full bg-[var(--color-accent-muted)] px-1.5 text-[10px] text-accent">
                    {act.badge}
                  </span>
                )}
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] text-secondary">{act.desc}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
