import { HStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { isTauriRuntime } from "../lib/agentBridge";
import { useThemeStore } from "../lib/theme";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";
import { BrandLogo } from "./BrandLogo";
import { FxRatePopover } from "./FxRatePopover";
import { WindowControls, isMacOsDesktop, toggleDesktopMaximize } from "./WindowControls";

const SECTION_TITLE: Record<NavSection, string> = {
  workbench: "报销工作台",
  inbox: "待报销票夹",
  batches: "报销批次",
  approvals: "已报销台账",
  memory: "报销记忆",
  usage: "运行监控与开销",
  settings: "偏好设置",
};

function SidebarToggleButton({
  collapsed,
  onToggle,
}: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? "展开侧边栏" : "收起侧边栏";
  return (
    <button
      type="button"
      onClick={onToggle}
      title={label}
      aria-label={label}
      className="flex h-7 w-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-muted hover:text-primary"
    >
      {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
    </button>
  );
}

function TopBarBreadcrumb({
  activeNav,
  activeSessionTitle,
  onSelectBatches,
}: {
  activeNav: NavSection;
  activeSessionTitle: string;
  onSelectBatches: () => void;
}) {
  if (activeNav !== "workbench") {
    return (
      <Text size="sm" color="secondary">
        {SECTION_TITLE[activeNav]}
      </Text>
    );
  }
  return (
    <HStack align="center" gap={1.5}>
      <button type="button" onClick={onSelectBatches} className="text-secondary hover:text-primary">
        <Text size="sm" color="secondary">
          全部批次
        </Text>
      </button>
      <Text size="xsm" color="secondary">
        /
      </Text>
      <span className="max-w-[240px] truncate">
        <Text size="sm" weight="semibold">
          {activeSessionTitle}
        </Text>
      </span>
    </HStack>
  );
}

function RuntimeStatusPill({
  isTauri,
  hasLlm,
  hasMailSource,
  connected,
  onOpenSettings,
}: {
  isTauri: boolean;
  hasLlm: boolean;
  hasMailSource: boolean;
  connected: boolean;
  onOpenSettings: () => void;
}) {
  const runtimeLabel = isTauri ? "桌面端" : connected ? "服务已连接" : "演示模式";
  const dotVariant = hasLlm ? "success" : connected ? "warning" : "neutral";
  return (
    <button
      type="button"
      onClick={onOpenSettings}
      className="hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-1 hover:bg-muted sm:inline-flex"
    >
      <StatusDot variant={dotVariant} label={runtimeLabel} />
      <Text size="xsm" color="secondary">
        {runtimeLabel}
      </Text>
      {connected && (
        <>
          <Text size="xsm" color="disabled">
            |
          </Text>
          <Text size="xsm" color={hasMailSource ? "primary" : "secondary"}>
            {hasMailSource ? "收票邮箱已连接" : "本地模式"}
          </Text>
        </>
      )}
    </button>
  );
}

export function TopBar() {
  const {
    activeNav,
    activeSessionTitle,
    setActiveNav,
    desktopStatus,
    sidebarCollapsed,
    toggleSidebar,
  } = useWorkbenchStore(
    useShallow((s) => ({
      activeNav: s.activeNav,
      activeSessionTitle: s.activeSessionTitle,
      setActiveNav: s.setActiveNav,
      desktopStatus: s.desktopStatus,
      sidebarCollapsed: s.sidebarCollapsed,
      toggleSidebar: s.toggleSidebar,
    })),
  );
  const colorMode = useThemeStore((s) => s.colorMode);
  const setColorMode = useThemeStore((s) => s.setColorMode);

  const isTauri = isTauriRuntime();
  const isMacTauri = isTauri && isMacOsDesktop();
  const isDark = colorMode === "dark";
  const themeToggleLabel = isDark ? "切换浅色模式" : "切换深色模式";

  return (
    <header
      data-tauri-drag-region={isTauri ? "" : undefined}
      className={`no-print z-10 flex h-11 shrink-0 select-none items-center justify-between pr-4 ${
        isMacTauri ? "pl-[78px]" : "pl-4"
      }`}
    >
      <HStack align="center" gap={2}>
        <SidebarToggleButton collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
        <button
          type="button"
          onClick={() => setActiveNav("batches")}
          className="flex items-center gap-2 text-left"
        >
          <BrandLogo className="h-6 w-6 shrink-0" />
          <Text size="sm" weight="semibold">
            Parity
          </Text>
        </button>
        <Text size="xsm" color="secondary">
          /
        </Text>
        <TopBarBreadcrumb
          activeNav={activeNav}
          activeSessionTitle={activeSessionTitle}
          onSelectBatches={() => setActiveNav("batches")}
        />
      </HStack>

      <div
        data-tauri-drag-region={isTauri ? "" : undefined}
        onDoubleClick={isTauri ? () => void toggleDesktopMaximize() : undefined}
        className="h-full min-w-4 flex-1"
      />

      <HStack align="center" gap={1.5}>
        <FxRatePopover />
        <button
          type="button"
          onClick={() => setColorMode(isDark ? "light" : "dark")}
          title={themeToggleLabel}
          aria-label={themeToggleLabel}
          className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
        <RuntimeStatusPill
          isTauri={isTauri}
          hasLlm={Boolean(desktopStatus?.hasLlm)}
          hasMailSource={Boolean(desktopStatus?.hasMailSource ?? desktopStatus?.hasFeishuMail)}
          connected={Boolean(desktopStatus)}
          onOpenSettings={() => setActiveNav("settings")}
        />
        <WindowControls />
      </HStack>
    </header>
  );
}
