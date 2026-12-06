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
import { useThemeStore } from "../lib/theme";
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

function navButtonClass(isP5r: boolean, active: boolean): string {
  if (isP5r) {
    return active
      ? "-skew-x-6 rounded-[3px] bg-[var(--color-accent)] text-white shadow-[3px_3px_0px_rgba(17,17,20,0.55)]"
      : "rounded-[3px] text-secondary transition-transform hover:-skew-x-3 hover:bg-muted hover:text-primary";
  }
  return active
    ? "rounded-lg bg-card text-accent shadow-xs ring-1 ring-border"
    : "rounded-lg text-secondary hover:bg-muted hover:text-primary";
}

export function NavRail() {
  const isP5r = useThemeStore((s) => s.themeId === "p5r");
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
        className={`relative flex w-[62px] flex-col items-center gap-1 py-2 transition-all ${navButtonClass(isP5r, active)}`}
      >
        <Icon className="h-[17px] w-[17px]" />
        {isP5r && active ? (
          <span className="text-[11px] font-extrabold tracking-wide text-white">{item.label}</span>
        ) : (
          <Text
            size="xsm"
            weight={active ? "semibold" : "medium"}
            color={active ? "accent" : "secondary"}
          >
            {item.label}
          </Text>
        )}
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
