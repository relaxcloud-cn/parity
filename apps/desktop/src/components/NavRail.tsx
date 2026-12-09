import {
  Activity,
  BookMarked,
  FileCheck2,
  FolderKanban,
  Inbox,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import type { ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";
import { useThemeStore } from "../lib/theme";
import { useInboxIngestStore } from "../lib/useInboxIngestStore";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";

interface NavItem {
  key: NavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const PRIMARY_ITEMS: NavItem[] = [
  { key: "batches", label: "全部批次", icon: FolderKanban },
  { key: "inbox", label: "待报销票夹", icon: Inbox },
  { key: "approvals", label: "报销台账", icon: FileCheck2 },
  { key: "memory", label: "报销记忆", icon: BookMarked },
  { key: "usage", label: "运行开销", icon: Activity },
];

function isNavActive(activeNav: NavSection, key: NavSection): boolean {
  return activeNav === key || (key === "batches" && activeNav === "workbench");
}

function navButtonClass(isP5r: boolean, active: boolean): string {
  if (isP5r) {
    return active
      ? "-skew-x-6 rounded-[3px] bg-[var(--color-accent)] text-white shadow-[3px_3px_0px_rgba(17,17,20,0.55)]"
      : "rounded-[3px] text-secondary transition-transform hover:-skew-x-3 hover:bg-muted hover:text-primary";
  }
  return active
    ? "rounded-lg bg-accent-muted text-accent font-medium"
    : "rounded-lg text-secondary hover:bg-muted hover:text-primary";
}

export function NavRail() {
  const isP5r = useThemeStore((s) => s.themeId === "p5r");
  const inboxRunning = useInboxIngestStore((s) => s.running);
  const { activeNav, setActiveNav, pendingSuggestionCount, inboxCount, sidebarCollapsed } =
    useWorkbenchStore(
      useShallow((s) => ({
        activeNav: s.activeNav,
        setActiveNav: s.setActiveNav,
        pendingSuggestionCount: s.pendingSuggestionCount,
        inboxCount: s.inboxCount,
        sidebarCollapsed: s.sidebarCollapsed,
      })),
    );

  const renderBtn = (item: NavItem) => {
    const Icon = item.icon;
    const active = isNavActive(activeNav, item.key);
    const badge =
      item.key === "memory" ? pendingSuggestionCount : item.key === "inbox" ? inboxCount : 0;
    const badgeText = badge > 9 ? "9+" : String(badge);

    if (sidebarCollapsed) {
      return (
        <button
          key={item.key}
          type="button"
          title={item.label}
          aria-label={item.label}
          onClick={() => setActiveNav(item.key)}
          className={`relative flex h-9 w-9 items-center justify-center transition-colors ${navButtonClass(isP5r, active)}`}
        >
          <Icon className="h-[17px] w-[17px] shrink-0" />
          {badge > 0 && (
            <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-error)] px-1 text-[9.5px] font-semibold leading-none text-[var(--color-on-error)]">
              {badgeText}
            </span>
          )}
        </button>
      );
    }

    return (
      <button
        key={item.key}
        type="button"
        onClick={() => setActiveNav(item.key)}
        className={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] transition-colors ${navButtonClass(isP5r, active)}`}
      >
        {item.key === "inbox" && inboxRunning ? (
          <Loader2 className="h-[16px] w-[16px] shrink-0 animate-spin text-accent" />
        ) : (
          <Icon className="h-[16px] w-[16px] shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {badge > 0 && (
          <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--color-error)] px-1 text-[10px] font-semibold leading-none text-[var(--color-on-error)]">
            {badgeText}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav
      className={`no-print flex shrink-0 flex-col justify-between pt-1 pb-3 transition-[width] duration-200 ease-out ${
        sidebarCollapsed ? "w-[56px] items-center px-2" : "w-[172px] px-2.5"
      }`}
    >
      <div className={`flex flex-col gap-1 ${sidebarCollapsed ? "items-center" : "w-full"}`}>
        {PRIMARY_ITEMS.map(renderBtn)}
      </div>
      <div className={sidebarCollapsed ? "flex justify-center" : "w-full"}>
        {renderBtn({ key: "settings", label: "偏好设置", icon: SlidersHorizontal })}
      </div>
    </nav>
  );
}
