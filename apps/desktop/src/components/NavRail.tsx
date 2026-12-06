import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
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
  { key: "memory", label: "报销规则", icon: BookMarked },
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
        className={`relative flex w-[62px] flex-col items-center gap-1 rounded-lg py-2 transition-colors ${
          active
            ? "bg-card text-accent shadow-xs ring-1 ring-border"
            : "text-secondary hover:bg-muted hover:text-primary"
        }`}
      >
        <Icon className="h-[17px] w-[17px]" />
        <Text
          size="xsm"
          weight={active ? "semibold" : "medium"}
          color={active ? "accent" : "secondary"}
        >
          {item.label}
        </Text>
        {badge > 0 && (
          <span className="absolute top-1 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-error)] px-1 text-[10px] font-semibold leading-none text-[var(--color-on-error)]">
            {badge > 9 ? "9+" : String(badge)}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav className="no-print flex w-[76px] shrink-0 flex-col items-center justify-between py-3">
      <VStack align="center" gap={1}>
        {PRIMARY_ITEMS.map(renderBtn)}
      </VStack>
      <div>{renderBtn({ key: "settings", label: "偏好设置", icon: SlidersHorizontal })}</div>
    </nav>
  );
}
