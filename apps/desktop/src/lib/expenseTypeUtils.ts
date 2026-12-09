import type { InvoiceRow } from "../types/agui";

export const COMMON_EXPENSE_TYPES = [
  "交通费",
  "技术研发费",
  "办公费",
  "餐费",
  "住宿费",
  "招待费",
] as const;

export function resolveExpenseType(
  inv: Pick<InvoiceRow, "expenseType" | "description" | "category">,
): string {
  const explicit = inv.expenseType?.trim();
  if (explicit) return explicit;

  const desc = inv.description.trim();
  if (desc) {
    const prefix = desc.split(/[（(:：·]/)[0]?.trim() ?? "";
    if (prefix.length >= 2 && prefix.length <= 10) {
      return prefix;
    }
  }

  if (inv.category === "travel") return "差旅费";
  if (inv.category === "entertainment") return "招待费";
  return "日常费用";
}
