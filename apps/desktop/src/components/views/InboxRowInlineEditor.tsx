import { Save, X } from "lucide-react";
import { useState } from "react";
import { COMMON_EXPENSE_TYPES } from "../../lib/expenseTypeUtils";
import type { InvoiceCategory, InvoiceRole, InvoiceRow } from "../../types/agui";

export interface InboxRowEditPatch {
  id: string;
  role: InvoiceRole;
  category: InvoiceCategory;
  expenseType: string;
  projectName: string;
  description: string;
}

export function InboxRowInlineEditor({
  row,
  onSave,
  onCancel,
}: {
  row: InvoiceRow;
  onSave: (patch: InboxRowEditPatch) => Promise<void>;
  onCancel: () => void;
}) {
  const [role, setRole] = useState<InvoiceRole>(row.role ?? "normal");
  const [category, setCategory] = useState<InvoiceCategory>(row.category);
  const [expenseType, setExpenseType] = useState(row.expenseType ?? "");
  const [projectName, setProjectName] = useState(row.projectName ?? "");
  const [description, setDescription] = useState(row.description);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        id: row.id,
        role,
        category,
        expenseType: expenseType.trim(),
        projectName: projectName.trim(),
        description: description.trim(),
      });
      onCancel();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2.5 space-y-2 border-t border-border pt-2.5 text-[12px]">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="block">
          <span className="text-[11px] text-secondary">票据类型</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as InvoiceRole)}
            className="mt-1 w-full rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          >
            <option value="normal">正常发票</option>
            <option value="substitute">替票</option>
            <option value="uninvoiced_expense">待补票</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-secondary">报销分类</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as InvoiceCategory)}
            className="mt-1 w-full rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          >
            <option value="daily">日常</option>
            <option value="travel">差旅</option>
            <option value="entertainment">招待</option>
            <option value="needs_review">待归类</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-secondary">费用类型</span>
          <input
            type="text"
            value={expenseType}
            onChange={(e) => setExpenseType(e.target.value)}
            placeholder="交通费 / 技术研发费"
            className="mt-1 w-full rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-[11px] text-secondary">归属项目 / 客户</span>
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="如：XX项目 / XX客户"
            className="mt-1 w-full rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-1">
        {COMMON_EXPENSE_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setExpenseType(t)}
            className={`rounded-full px-2 py-0.5 text-[10.5px] transition-colors ${
              expenseType.trim() === t
                ? "bg-accent-muted font-medium text-accent"
                : "border border-border bg-card text-secondary hover:text-primary"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block flex-1">
          <span className="text-[11px] text-secondary">详细用途</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="补充事由、日期或业务背景"
            className="mt-1 w-full rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent"
          />
        </label>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-[11.5px] text-secondary hover:text-primary"
          >
            <X className="h-3 w-3" />
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1 rounded-full bg-accent-bg px-3 py-1.5 text-[11.5px] font-medium text-on-accent hover:opacity-90 disabled:opacity-45"
          >
            <Save className="h-3 w-3" />
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
