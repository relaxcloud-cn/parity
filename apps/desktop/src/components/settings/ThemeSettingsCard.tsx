import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, Palette } from "lucide-react";
import { type ColorMode, THEME_PRESETS, type ThemeId, useThemeStore } from "../../lib/theme";

interface ThemeSettingsCardProps {
  onChanged?: (message: string) => void;
}

export function ThemeSettingsCard({ onChanged }: ThemeSettingsCardProps) {
  const themeId = useThemeStore((s) => s.themeId);
  const colorMode = useThemeStore((s) => s.colorMode);
  const setThemeId = useThemeStore((s) => s.setThemeId);
  const setColorMode = useThemeStore((s) => s.setColorMode);

  const handleSelectTheme = (id: ThemeId) => {
    setThemeId(id);
    const preset = THEME_PRESETS.find((t) => t.id === id);
    if (preset && onChanged) {
      onChanged(`已切换至「${preset.name}」主题`);
    }
  };

  const handleSelectMode = (mode: ColorMode) => {
    setColorMode(mode);
    const label = mode === "light" ? "浅色模式" : mode === "dark" ? "深色模式" : "跟随系统";
    onChanged?.(`已切换至${label}`);
  };

  return (
    <Card padding={4}>
      <VStack gap={4}>
        <HStack justify="between" align="center" gap={2}>
          <HStack align="center" gap={2}>
            <Palette className="h-4 w-4 text-secondary" />
            <Text size="base" weight="semibold">
              外观与工作台主题
            </Text>
          </HStack>
          <Badge variant="neutral" label="Apple 风格 · 即时生效" />
        </HStack>

        <Text size="sm" color="secondary">
          采用 macOS Apple 视觉规范（SF Pro
          字体、通透浅灰画布与柔和发丝线边框），支持浅色、深色与跟随系统。
        </Text>

        <VStack gap={1.5}>
          <Text size="xsm" weight="medium" color="secondary">
            明暗外观
          </Text>
          <SegmentedControl
            label="明暗外观"
            value={colorMode}
            onChange={(val) => handleSelectMode(val as ColorMode)}
            size="sm"
            layout="fill"
          >
            <SegmentedControlItem value="light" label="浅色" />
            <SegmentedControlItem value="dark" label="深色" />
            <SegmentedControlItem value="system" label="跟随系统" />
          </SegmentedControl>
        </VStack>

        <VStack gap={1.5}>
          <Text size="xsm" weight="medium" color="secondary">
            配色方案
          </Text>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {THEME_PRESETS.map((preset) => {
              const active = themeId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTheme(preset.id)}
                  className="text-left"
                >
                  <Card
                    padding={3}
                    variant={active ? "blue" : "default"}
                    elevation={active ? "low" : "none"}
                  >
                    <HStack justify="between" align="start" gap={2}>
                      <VStack gap={1}>
                        <HStack align="center" gap={2}>
                          <Text size="sm" weight="semibold">
                            {preset.name}
                          </Text>
                          <HStack align="center" gap={1}>
                            {preset.swatches.map((hex) => (
                              <span
                                key={hex}
                                style={{ backgroundColor: hex }}
                                className="h-2.5 w-2.5 rounded-full border border-border"
                              />
                            ))}
                          </HStack>
                        </HStack>
                        <Text size="xsm" color="secondary">
                          {preset.tagline}
                        </Text>
                      </VStack>
                      {active && <Check className="h-4 w-4 shrink-0 text-accent" />}
                    </HStack>
                  </Card>
                </button>
              );
            })}
          </div>
        </VStack>
      </VStack>
    </Card>
  );
}
