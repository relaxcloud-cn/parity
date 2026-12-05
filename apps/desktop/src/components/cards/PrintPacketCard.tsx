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
    <div className="rounded-[16px] border border-[#34c759]/25 bg-[#f4fbf6] p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex items-center justify-between text-[13px] font-semibold text-[#1d1d1f]">
        <span className="inline-flex items-center gap-2">
          <Printer className="h-4 w-4 text-[#1d7a36]" />
          {card.title}
        </span>
        <span className="apple-num text-[#1d7a36]">
          合计 ¥{String(card.payload.totalYuan ?? "0.00")}
        </span>
      </div>

      <div className="apple-num mt-2 flex gap-4 text-[12px] text-[#6e6e73]">
        <span>日常费用 {String(card.payload.dailyCount ?? 0)} 份</span>
        <span>差旅费用 {String(card.payload.travelCount ?? 0)} 份</span>
        <span>业务招待费 {String(card.payload.entertainmentCount ?? 0)} 份</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
        <button
          type="button"
          onClick={() => setLayout(layout === "2-up" ? "1-up" : "2-up")}
          className="apple-ease rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[#424245] hover:bg-[#f5f5f7]"
        >
          拼版：{layout === "2-up" ? "A4 每页两张（推荐）" : "A4 每页一张"}
        </button>
        <button
          type="button"
          onClick={() => setInterleaved(!interleaved)}
          className="apple-ease rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[#424245] hover:bg-[#f5f5f7]"
        >
          装订：{interleaved ? "按贴票单穿插对应票据" : "先贴票单后附全部票据"}
        </button>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "preview_sheet", payload: { layout, interleaved } },
              "已开启贴票单预览",
            )
          }
          className="apple-ease rounded-full bg-[#1d7a36] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#19692e] active:scale-[0.98]"
        >
          预览贴票单
        </button>
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "export_zip", payload: { layout, interleaved } },
              "已导出明细与票据归档",
            )
          }
          className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.1] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
        >
          <FileArchive className="h-3.5 w-3.5 text-[#6e6e73]" />
          导出明细与归档
        </button>
      </div>
    </div>
  );
}
