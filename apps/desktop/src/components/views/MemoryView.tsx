import { BookMarked, Sparkles } from "lucide-react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

const KEY_LABELS: Record<string, string> = {
  home_city: "常驻办公城市",
  project_city_map: "出差目的地与项目映射",
  dining_invoice_policy: "餐饮与招待票据归类偏好",
};

export function MemoryView() {
  const { memories, openProfileCard } = useWorkbenchStore();

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="apple-surface flex items-center justify-between rounded-[20px] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            个人归类规则
          </h2>
          <p className="mt-0.5 text-[12px] text-[#86868b]">
            在核验中确认过的常驻地、项目归属与常用事由均持久保存于本地，支持随时通过助手卡片调整。
          </p>
        </div>
        <button
          type="button"
          onClick={openProfileCard}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          通过助手卡片调整规则
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {memories.length === 0 ? (
          <div className="apple-surface rounded-[20px] p-10 text-center text-[12.5px] text-[#6e6e73]">
            尚未保存个性化归类规则。点击右上角「通过助手卡片调整规则」，或在工作台直接告知助手您的报销偏好。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {memories.map((item) => (
              <div
                key={item.key}
                className="apple-surface flex flex-col justify-between rounded-[20px] p-5"
              >
                <div>
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#5856d6]/10 text-[#5856d6]">
                    <BookMarked className="h-4 w-4" />
                  </span>
                  <h3 className="mt-3 text-[13.5px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
                    {KEY_LABELS[item.key] ?? item.key}
                  </h3>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#424245]">
                    {item.content}
                  </p>
                </div>
                <div className="apple-num mt-4 text-[11px] text-[#86868b]">
                  更新于 {item.updated_at.slice(0, 10)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
