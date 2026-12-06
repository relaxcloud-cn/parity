import type { ApprovalPreviewField } from "../lib/approvalApi";

interface FieldListCell {
  id: string;
  name?: string;
  type?: string;
  value?: unknown;
}

interface Props {
  fields: ApprovalPreviewField[];
  onChangeField: (id: string, value: unknown) => void;
}

function ShortFieldControl({
  field,
  onChange,
}: {
  field: ApprovalPreviewField;
  onChange: (value: string) => void;
}) {
  const strVal = typeof field.value === "string" ? field.value : String(field.value ?? "");
  const inputId = `approval_field_${field.id}`;
  const hasOptions = field.widgetType === "radioV2" && (field.options?.length ?? 0) > 0;

  return (
    <div className="block">
      <label htmlFor={inputId} className="text-[11px] font-medium text-secondary">
        {field.name}
      </label>
      {hasOptions ? (
        <select
          id={inputId}
          value={strVal}
          disabled={!field.editable}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-1.5 text-[12.5px] font-medium text-primary outline-none focus:border-accent disabled:bg-muted"
        >
          {field.options?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={inputId}
          type="text"
          value={strVal}
          disabled={!field.editable}
          onChange={(e) => onChange(e.target.value)}
          className="tabular-nums mt-1 w-full rounded-xl border border-border bg-card px-3 py-1.5 text-[12.5px] text-primary outline-none focus:border-accent disabled:bg-muted disabled:font-semibold"
        />
      )}
    </div>
  );
}

function formatCellDisplay(val: string, cellType?: string): string {
  if (cellType === "amount" || cellType === "number") return `¥${val}`;
  if (cellType === "date") {
    const match = val.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match?.[1]) return match[1];
  }
  return val;
}

function FieldListCellEditor({
  cell,
  editable,
  options,
  onChange,
}: {
  cell: FieldListCell;
  editable: boolean;
  options: string[];
  onChange: (val: string) => void;
}) {
  const val = String(cell.value ?? "");
  const isAmount = cell.type === "amount" || cell.type === "number";
  const isDate = cell.type === "date";
  const canEdit = editable && !isAmount && !isDate;
  const selectOpts =
    options.length > 0 && val && !options.includes(val) ? [val, ...options] : options;

  let content = (
    <span
      className={`px-1 text-secondary ${isAmount || isDate ? "tabular-nums whitespace-nowrap" : ""}`}
    >
      {formatCellDisplay(val, cell.type)}
    </span>
  );
  if (canEdit && selectOpts.length > 0) {
    content = (
      <select
        value={val}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-[82px] rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] text-primary outline-none hover:border-border focus:border-accent focus:bg-card"
      >
        {selectOpts.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  } else if (canEdit) {
    content = (
      <input
        type="text"
        value={val}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-[76px] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[11.5px] text-primary outline-none hover:border-border focus:border-accent focus:bg-card"
      />
    );
  }

  return (
    <td
      className={`px-2 py-1.5 ${isAmount ? "tabular-nums whitespace-nowrap text-right font-semibold text-primary" : isDate ? "tabular-nums whitespace-nowrap" : ""}`}
    >
      {content}
    </td>
  );
}

function FieldListTable({
  field,
  onChangeRows,
}: {
  field: ApprovalPreviewField;
  onChangeRows: (rows: FieldListCell[][]) => void;
}) {
  const rows = Array.isArray(field.value) ? (field.value as FieldListCell[][]) : [];
  const columns = rows[0] ?? [];

  const updateCell = (rowIdx: number, colIdx: number, nextVal: string) => {
    const next = rows.map((row, ri) =>
      ri === rowIdx ? row.map((c, ci) => (ci === colIdx ? { ...c, value: nextVal } : c)) : row,
    );
    onChangeRows(next);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border bg-muted px-3 py-2">
        <span className="text-[11.5px] font-semibold text-primary">{field.name}</span>
        <span className="tabular-nums text-[11px] text-secondary">共 {rows.length} 笔明细</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="border-b border-border bg-muted/60 text-[10.5px] font-medium text-secondary">
              <th className="w-8 whitespace-nowrap px-2.5 py-1.5 text-center">#</th>
              {columns.map((col, ci) => (
                <th
                  key={`${field.id}_h_${ci}`}
                  className={`whitespace-nowrap px-2.5 py-1.5 ${
                    col.type === "amount" || col.type === "number" ? "text-right" : ""
                  }`}
                >
                  {col.name ?? col.id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((cells, ri) => (
              <tr key={`${field.id}_r_${ri}`} className="hover:bg-muted/70">
                <td className="tabular-nums px-2.5 py-1.5 text-center text-secondary">{ri + 1}</td>
                {cells.map((cell, ci) => (
                  <FieldListCellEditor
                    key={`${field.id}_${ri}_${ci}`}
                    cell={cell}
                    editable={field.editable}
                    options={field.childOptions?.[cell.id] ?? []}
                    onChange={(nextVal) => updateCell(ri, ci, nextVal)}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ApprovalFieldPreview({ fields, onChangeField }: Props) {
  const shortFields = fields.filter(
    (f) =>
      f.widgetType !== "formula" &&
      f.widgetType !== "attachmentV2" &&
      f.widgetType !== "textarea" &&
      f.widgetType !== "fieldList",
  );
  const textareaFields = fields.filter((f) => f.widgetType === "textarea");
  const listFields = fields.filter((f) => f.widgetType === "fieldList");

  return (
    <div className="space-y-3.5">
      {shortFields.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {shortFields.map((field) => (
            <ShortFieldControl
              key={field.id}
              field={field}
              onChange={(val) => onChangeField(field.id, val)}
            />
          ))}
        </div>
      )}

      {listFields.map((field) => (
        <FieldListTable
          key={field.id}
          field={field}
          onChangeRows={(rows) => onChangeField(field.id, rows)}
        />
      ))}

      {textareaFields.map((field) => {
        const strVal = typeof field.value === "string" ? field.value : String(field.value ?? "");
        const inputId = `approval_field_${field.id}`;
        return (
          <div key={field.id} className="block">
            <label htmlFor={inputId} className="text-[11px] font-medium text-secondary">
              {field.name}
            </label>
            <textarea
              id={inputId}
              rows={3}
              value={strVal}
              disabled={!field.editable}
              onChange={(e) => onChangeField(field.id, e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-[12px] leading-relaxed text-primary outline-none focus:border-accent disabled:bg-muted"
            />
          </div>
        );
      })}
    </div>
  );
}
