import {
  Activity,
  BookMarked,
  FileCheck2,
  FolderKanban,
  LayoutGrid,
  SlidersHorizontal,
} from "lucide-react";
import type { ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";

interface NavItem {
  key: NavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const PRIMARY_ITEMS: NavItem[] = [
  { key: "batches", label: "全部批次", icon: FolderKanban },
  { key: "workbench", label: "工作台", icon: LayoutGrid },
  { key: "approvals", label: "报销台账", icon: FileCheck2 },
  { key: "memory", label: "报销习惯", icon: BookMarked },
  { key: "usage", label: "运行开销", icon: Activity },
];

export function NavRail() {
  const { activeNav, setActiveNav, pendingSuggestionCount } = useWorkbenchStore(
    useShallow((s) => ({
      activeNav: s.activeNav,
      setActiveNav: s.setActiveNav,
      pendingSuggestionCount: s.pendingSuggestionCount,
    })),
  );

  const renderBtn = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeNav === item.key;
    const badge = item.key === "memory" && pendingSuggestionCount > 0 ? pendingSuggestionCount : 0;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => setActiveNav(item.key)}
        className={`apple-ease relative flex w-[60px] flex-col items-center gap-1 rounded-[14px] py-2.5 text-[11px] font-medium active:scale-[0.96] ${
          active
            ? "bg-white text-[#0071e3] shadow-[0_1px_3px_rgba(0,0,0,0.06),0_4px_12px_rgba(0,0,0,0.04)]"
            : "text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
        }`}
      >
        <Icon className="h-[17px] w-[17px]" />
        <span className="tracking-[-0.01em]">{item.label}</span>
        {badge > 0 && (
          <span className="apple-num absolute top-1.5 right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#ff3b30] px-1 text-[10px] font-semibold leading-none text-white shadow-xs">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav className="no-print flex w-[76px] shrink-0 flex-col items-center justify-between py-3.5">
      <div className="flex flex-col items-center gap-1.5">{PRIMARY_ITEMS.map(renderBtn)}</div>
      <div>{renderBtn({ key: "settings", label: "偏好设置", icon: SlidersHorizontal })}</div>
    </nav>
  );
}
