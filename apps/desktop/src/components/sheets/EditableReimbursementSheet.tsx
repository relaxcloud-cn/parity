import type { AppConfigSummary, InvoiceCategory, InvoiceRow } from "../../types/agui";
import { DailyExpenseSheet, type DailySheetMode } from "./DailyExpenseSheet";
import { EntertainmentExpenseSheet } from "./EntertainmentExpenseSheet";
import { TravelExpenseSheet } from "./TravelExpenseSheet";

type SheetTab = Exclude<InvoiceCategory, "needs_review">;

interface Props {
  tab: SheetTab;
  invoices: InvoiceRow[];
  config: AppConfigSummary | null;
  dailyMode?: DailySheetMode;
}

export function EditableReimbursementSheet({
  tab,
  invoices,
  config,
  dailyMode = "grouped",
}: Props) {
  return (
    <div
      className="print-reset mx-auto w-full max-w-[760px] bg-white p-7 text-[12px] text-black"
      style={{ fontFamily: '"Songti SC", "SimSun", "STSong", "PingFang SC", serif' }}
    >
      {tab === "daily" && (
        <DailyExpenseSheet invoices={invoices} config={config} mode={dailyMode} />
      )}
      {tab === "travel" && <TravelExpenseSheet invoices={invoices} config={config} />}
      {tab === "entertainment" && <EntertainmentExpenseSheet invoices={invoices} config={config} />}
    </div>
  );
}
