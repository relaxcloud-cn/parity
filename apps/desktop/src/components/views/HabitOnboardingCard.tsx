import { Check, ClipboardList, X } from "lucide-react";
import { useState } from "react";

export interface HabitSurveyItem {
  key: string;
  content: string;
}

interface HabitOnboardingCardProps {
  onSubmit: (items: HabitSurveyItem[]) => Promise<void>;
  onSkip: () => void;
}

const CITY_PRESETS = ["北京", "上海", "深圳", "杭州", "广州", "成都"];
const OVERTIME_PRESETS = [
  "工作日 20:00 后及周末加班打车归日常报销",
  "工作日 21:00 后及周末加班打车归日常报销",
  "仅周末及法定节假日加班打车归日常报销",
];

export function HabitOnboardingCard({ onSubmit, onSkip }: HabitOnboardingCardProps) {
  const [city, setCity] = useState("");
  const [officeArea, setOfficeArea] = useState("");
  const [homeArea, setHomeArea] = useState("");
  const [overtimeRule, setOvertimeRule] = useState("");
  const [travelNote, setTravelNote] = useState("");
  const [saving, setSaving] = useState(false);

  const collectItems = (): HabitSurveyItem[] => {
    const items: HabitSurveyItem[] = [];
    const c = city.trim();
    if (c) {
      items.push({
        key: "home_city",
        content: `${c}（市内消费默认归日常/招待，跨城往返默认归差旅）`,
      });
    }
    const office = officeArea.trim();
    if (office) {
      items.push({
        key: "office_location",
        content: `公司办公地附近：${office}`,
      });
    }
    const home = homeArea.trim();
    if (home) {
      items.push({
        key: "home_location",
        content: `个人居住地附近：${home}`,
      });
    }
    const ot = overtimeRule.trim();
    if (ot) {
      items.push({
        key: "overtime_taxi_window",
        content: ot,
      });
    }
    const tr = travelNote.trim();
    if (tr) {
      items.push({
        key: "project_city_map",
        content: tr,
      });
    }
    return items;
  };

  const filledCount = collectItems().length;

  const handleSave = async () => {
    const items = collectItems();
    if (items.length === 0) {
      onSkip();
      return;
    }
    setSaving(true);
    try {
      await onSubmit(items);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-accent bg-[#f7faff] p-4 shadow-[0_1px_6px_rgba(59,91,219,0.06)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-muted text-accent">
            <ClipboardList className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[12.5px] font-semibold text-primary">
              快速初始化报销习惯（均为选填）
            </div>
            <div className="text-[11px] text-secondary">
              留空或跳过不影响使用，后续核验将自动归纳习惯建议
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onSkip}
          title="暂时跳过"
          className="rounded-full p-1 text-secondary hover:bg-muted hover:text-primary"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3.5 space-y-3 text-[12px]">
        <div>
          <div className="mb-1.5 text-[11px] font-medium text-secondary">1. 常驻办公城市</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CITY_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setCity((cur) => (cur === preset ? "" : preset))}
                className={`transition-colors rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  city === preset
                    ? "bg-accent-bg text-white"
                    : "border border-border bg-card text-secondary hover:border-accent"
                }`}
              >
                {preset}
              </button>
            ))}
            <input
              value={CITY_PRESETS.includes(city) ? "" : city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="其他城市…"
              className="w-24 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] text-primary outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="mb-1 text-[11px] font-medium text-secondary">2. 公司附近地标</div>
            <input
              value={officeArea}
              onChange={(e) => setOfficeArea(e.target.value)}
              placeholder="如：XX科技园 / XX大厦"
              className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-[11.5px] text-primary outline-none focus:border-accent"
            />
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-secondary">住处附近片区</div>
            <input
              value={homeArea}
              onChange={(e) => setHomeArea(e.target.value)}
              placeholder="如：XX地铁站（无需门牌）"
              className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-[11.5px] text-primary outline-none focus:border-accent"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-medium text-secondary">3. 加班打车口径</div>
          <div className="flex flex-wrap gap-1.5">
            {OVERTIME_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setOvertimeRule((cur) => (cur === preset ? "" : preset))}
                className={`transition-colors rounded-full px-2.5 py-1 text-[11px] ${
                  overtimeRule === preset
                    ? "bg-accent-bg font-medium text-white"
                    : "border border-border bg-card text-secondary hover:border-accent"
                }`}
              >
                {preset.replace("加班打车归日常报销", "")}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[11px] font-medium text-secondary">
            4. 常去出差地与对应项目（选填）
          </div>
          <input
            value={travelNote}
            onChange={(e) => setTravelNote(e.target.value)}
            placeholder="如：去上海张江 → 华东交付项目"
            className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-[11.5px] text-primary outline-none focus:border-accent"
          />
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onSkip}
          className="transition-colors rounded-full px-3 py-1.5 text-[11.5px] font-medium text-secondary hover:bg-muted hover:text-secondary"
        >
          暂时跳过
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="transition-colors inline-flex items-center gap-1 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-accent-bg active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          {filledCount > 0 ? `保存这 ${filledCount} 项` : "跳过"}
        </button>
      </div>
    </div>
  );
}
