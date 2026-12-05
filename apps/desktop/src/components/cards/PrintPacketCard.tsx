import { FileArchive, Printer } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function PrintPacketCard({ card, onAction }: Props) {
  const [layout, setLayout] = useState<"2-up" | "1-up">("2-up");
  const [interleaved, setInterleaved] = useState(true);

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 shadow-xs">
      <div className="flex items-center justify-between text-sm font-semibold text-emerald-950">
        <span className="inline-flex items-center gap-2">
          <Printer className="h-4 w-4 text-emerald-600" />
          {card.title}
        </span>
        <span className="font-mono text-emerald-700">
          合计 ¥{String(card.payload.totalYuan ?? "0.00")}
        </span>
      </div>

      <div className="mt-2 flex gap-3 text-xs text-slate-600">
        <span>日常 {String(card.payload.dailyCount ?? 0)} 单</span>
        <span>差旅 {String(card.payload.travelCount ?? 0)} 单</span>
        <span>招待 {String(card.payload.entertainmentCount ?? 0)} 单</span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => setLayout(layout === "2-up" ? "1-up" : "2-up")}
          className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-emerald-800"
        >
          拼版：{layout === "2-up" ? "A4 1页2张（推荐）" : "A4 1页1张"}
        </button>
        <button
          type="button"
          onClick={() => setInterleaved(!interleaved)}
          className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-emerald-800"
        >
          装订：{interleaved ? "贴票单穿插对应发票" : "先贴票单后全部发票"}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "preview_sheet", payload: { layout, interleaved } },
              "已打开贴票单预览",
            )
          }
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
        >
          预览贴票单
        </button>
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "export_zip", payload: { layout, interleaved } },
              "已导出打印包与 ZIP",
            )
          }
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <FileArchive className="h-3.5 w-3.5" />
          导出打印 PDF + ZIP
        </button>
      </div>
    </div>
  );
}
