import { Calendar, FolderUp, Mail } from "lucide-react";

export interface DatePreset {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
}

export function KickoffDateSection({
  presets,
  startDate,
  endDate,
  onStartChange,
  onEndChange,
}: {
  presets: DatePreset[];
  startDate: string;
  endDate: string;
  onStartChange: (v: string) => void;
  onEndChange: (v: string) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 font-medium text-[#424245]">
        <Calendar className="h-3.5 w-3.5 text-[#86868b]" />
        <span>1. 报销消费时间段</span>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {presets.map((preset) => {
          const active = startDate === preset.startDate && endDate === preset.endDate;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                onStartChange(preset.startDate);
                onEndChange(preset.endDate);
              }}
              className={`apple-ease rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                active
                  ? "border-[#0071e3] bg-[#0071e3] text-white"
                  : "border-black/[0.08] bg-white text-[#424245] hover:border-[#0071e3]/40"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="date"
          value={startDate}
          onChange={(e) => onStartChange(e.target.value)}
          className="rounded-xl border border-black/[0.09] bg-white px-2.5 py-1 text-[12px] outline-none focus:border-[#0071e3]"
        />
        <span className="text-[#86868b]">至</span>
        <input
          type="date"
          value={endDate}
          onChange={(e) => onEndChange(e.target.value)}
          className="rounded-xl border border-black/[0.09] bg-white px-2.5 py-1 text-[12px] outline-none focus:border-[#0071e3]"
        />
      </div>
    </div>
  );
}

export function KickoffSourceSection({
  hasMail,
  source,
  mailFolder,
  includeInbox,
  onSourceChange,
  onFolderChange,
  onInboxChange,
}: {
  hasMail: boolean;
  source: "mail" | "local";
  mailFolder: string;
  includeInbox: boolean;
  onSourceChange: (v: "mail" | "local") => void;
  onFolderChange: (v: string) => void;
  onInboxChange: (v: boolean) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 font-medium text-[#424245]">2. 本次收票方式</div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!hasMail}
          onClick={() => onSourceChange("mail")}
          className={`apple-ease inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-medium disabled:opacity-45 ${
            source === "mail"
              ? "border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]"
              : "border-black/[0.08] bg-white text-[#424245] hover:bg-[#f5f5f7]"
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          {hasMail ? "从飞书邮箱同步" : "飞书邮箱未连接"}
        </button>
        <button
          type="button"
          onClick={() => onSourceChange("local")}
          className={`apple-ease inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-medium ${
            source === "local"
              ? "border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]"
              : "border-black/[0.08] bg-white text-[#424245] hover:bg-[#f5f5f7]"
          }`}
        >
          <FolderUp className="h-3.5 w-3.5" />
          仅处理本地上传 / 图片
        </button>
      </div>
      {source === "mail" && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11.5px] text-[#6e6e73]">
          <label className="inline-flex items-center gap-1.5">
            <span>文件夹</span>
            <input
              value={mailFolder}
              onChange={(e) => onFolderChange(e.target.value)}
              className="w-24 rounded-lg border border-black/[0.09] bg-white px-2 py-1 text-[11.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
            />
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeInbox}
              onChange={(e) => onInboxChange(e.target.checked)}
              className="accent-[#0071e3]"
            />
            <span>同时检索收件箱，避免未归档发票遗漏</span>
          </label>
        </div>
      )}
    </div>
  );
}
