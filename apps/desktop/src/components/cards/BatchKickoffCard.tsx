import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";
import { type DatePreset, KickoffDateSection, KickoffSourceSection } from "./BatchKickoffFields";

const FOCUS_OPTIONS = [
  { id: "all", label: "全部自动分单" },
  { id: "travel", label: "出差差旅" },
  { id: "daily", label: "加班打车 / 市内交通" },
  { id: "entertainment", label: "客户招待" },
  { id: "foreign", label: "海外订阅 / 境外收据" },
] as const;

const str = (p: Record<string, unknown>, k: string, fb = "") =>
  typeof p[k] === "string" ? (p[k] as string) : fb;

export function BatchKickoffCard({
  card,
  onAction,
}: {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}) {
  const p = card.payload;
  const presets = Array.isArray(p.presets) ? (p.presets as DatePreset[]) : [];
  const projectHints = Array.isArray(p.projectHints)
    ? p.projectHints.filter((x): x is string => typeof x === "string")
    : [];
  const hasMail = Boolean(p.hasFeishuMail);

  const [startDate, setStartDate] = useState(str(p, "startDate"));
  const [endDate, setEndDate] = useState(str(p, "endDate"));
  const [source, setSource] = useState<"mail" | "local">(
    str(p, "source") === "mail" && hasMail ? "mail" : "local",
  );
  const [mailFolder, setMailFolder] = useState(str(p, "mailFolder", "invoce"));
  const [includeInbox, setIncludeInbox] = useState(Boolean(p.includeInbox));
  const [focusCategory, setFocusCategory] = useState(str(p, "focusCategory", "all"));
  const [projectName, setProjectName] = useState(str(p, "projectName"));

  const handleStart = () => {
    const folder = mailFolder.trim() || "invoce";
    const label =
      source === "mail"
        ? `${startDate} ~ ${endDate} · 飞书邮箱（${folder}）`
        : `${startDate} ~ ${endDate} · 仅本地上传`;
    onAction(
      {
        card_id: card.card_id,
        action: "start_batch_kickoff",
        payload: {
          startDate,
          endDate,
          source,
          mailFolder: folder,
          includeInbox,
          focusCategory,
          projectName: projectName.trim(),
        },
      },
      label,
    );
  };

  return (
    <div className="rounded-[18px] border border-[#0071e3]/20 bg-gradient-to-b from-[#f5f9ff] to-white p-4 shadow-[0_2px_10px_rgba(0,113,227,0.06)]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1d1d1f]">
          <Sparkles className="h-4 w-4 text-[#0071e3]" />
          {card.title}
        </span>
        <span className="rounded-full bg-[#0071e3]/10 px-2.5 py-0.5 text-[10.5px] font-medium text-[#0071e3]">
          快捷起手
        </span>
      </div>

      <div className="mt-3 space-y-3 text-[12px]">
        <KickoffDateSection
          presets={presets}
          startDate={startDate}
          endDate={endDate}
          onStartChange={setStartDate}
          onEndChange={setEndDate}
        />
        <KickoffSourceSection
          hasMail={hasMail}
          source={source}
          mailFolder={mailFolder}
          includeInbox={includeInbox}
          onSourceChange={setSource}
          onFolderChange={setMailFolder}
          onInboxChange={setIncludeInbox}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 font-medium text-[#424245]">3. 费用侧重（可选）</div>
            <div className="flex flex-wrap gap-1.5">
              {FOCUS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFocusCategory(opt.id)}
                  className={`apple-ease rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    focusCategory === opt.id
                      ? "border-[#1d1d1f] bg-[#1d1d1f] text-white"
                      : "border-black/[0.08] bg-white text-[#424245] hover:bg-[#f5f5f7]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 font-medium text-[#424245]">4. 关联项目（可选）</div>
            <input
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="如：华东交付项目（留空按报销习惯自动归类）"
              className="w-full rounded-xl border border-black/[0.09] bg-white px-2.5 py-1.5 text-[11.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
            />
            {projectHints.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {projectHints.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    onClick={() => setProjectName(hint)}
                    className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] text-[#424245] hover:bg-[#0071e3]/12 hover:text-[#0071e3]"
                  >
                    + {hint}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "skip_kickoff", payload: {} },
              "已跳过引导，自由对话",
            )
          }
          className="apple-ease rounded-full px-3 py-1.5 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
        >
          跳过引导，直接对话 / 传图
        </button>
        <button
          type="button"
          onClick={handleStart}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white shadow-[0_1px_3px_rgba(0,113,227,0.3)] hover:bg-[#0077ed] active:scale-[0.98]"
        >
          {source === "mail" ? "按此范围同步并核验" : "确认，开始上传本地票据"}
        </button>
      </div>
    </div>
  );
}
