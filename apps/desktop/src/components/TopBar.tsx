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

const SECTION_TITLE: Record<NavSection, string> = {
  workbench: "报销工作台",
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
  const runtimeLabel = isTauri ? "桌面端" : desktopStatus ? "服务已连接" : "演示模式";
  const llmReady = Boolean(desktopStatus?.hasLlm);
  const dotVariant = llmReady ? "success" : desktopStatus ? "warning" : "neutral";
  const nextMode = colorMode === "dark" ? "light" : "dark";

  return (
    <header className="no-print z-10 flex h-11 shrink-0 items-center justify-between px-4">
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
        {activeNav === "workbench" ? (
          <HStack align="center" gap={1.5}>
            <button
              type="button"
              onClick={() => setActiveNav("batches")}
              className="text-secondary hover:text-primary"
            >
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
        ) : (
          <Text size="sm" color="secondary">
            {SECTION_TITLE[activeNav]}
          </Text>
        )}
      </HStack>

      <HStack align="center" gap={1.5}>
        <FxRatePopover />
        <button
          type="button"
          onClick={() => setColorMode(nextMode)}
          title={colorMode === "dark" ? "切换浅色模式" : "切换深色模式"}
          aria-label={colorMode === "dark" ? "切换浅色模式" : "切换深色模式"}
          className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          {colorMode === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveNav("settings")}
          className="hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-1 hover:bg-muted sm:inline-flex"
        >
          <StatusDot variant={dotVariant} label={runtimeLabel} />
          <Text size="xsm" color="secondary">
            {runtimeLabel}
          </Text>
          {desktopStatus && (
            <>
              <Text size="xsm" color="disabled">
                |
              </Text>
              <Text size="xsm" color={desktopStatus.hasFeishuMail ? "primary" : "secondary"}>
                {desktopStatus.hasFeishuMail ? "企业邮箱已连接" : "本地模式"}
              </Text>
            </>
          )}
        </button>
      </HStack>
    </header>
  );
}
