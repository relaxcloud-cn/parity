import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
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
  const hasMail = Boolean(p.hasMailSource ?? p.hasFeishuMail);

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
        ? `${startDate} ~ ${endDate} · 收票邮箱（${folder}）`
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
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2}>
          <HStack align="center" gap={1.5}>
            <Sparkles className="h-4 w-4 text-accent" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          <Badge variant="info" label="核验配置" />
        </HStack>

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
          <VStack gap={1.5}>
            <Text size="xsm" weight="medium" color="secondary">
              3. 费用侧重（可选）
            </Text>
            <HStack wrap="wrap" gap={1.5}>
              {FOCUS_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  variant={focusCategory === opt.id ? "primary" : "secondary"}
                  size="sm"
                  label={opt.label}
                  onClick={() => setFocusCategory(opt.id)}
                />
              ))}
            </HStack>
          </VStack>

          <VStack gap={1.5}>
            <TextInput
              label="4. 关联项目（可选）"
              size="sm"
              value={projectName}
              onChange={setProjectName}
              placeholder="如：华东交付项目（留空按报销记忆自动归类）"
            />
            {projectHints.length > 0 && (
              <HStack wrap="wrap" gap={1}>
                {projectHints.map((hint) => (
                  <Button
                    key={hint}
                    variant="ghost"
                    size="sm"
                    label={`+ ${hint}`}
                    onClick={() => setProjectName(hint)}
                  />
                ))}
              </HStack>
            )}
          </VStack>
        </div>

        <Divider />

        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <Button
            variant="ghost"
            size="sm"
            label="跳过配置，直接核验或上传"
            onClick={() =>
              onAction(
                { card_id: card.card_id, action: "skip_kickoff", payload: {} },
                "已跳过引导，自由对话",
              )
            }
          />
          <Button
            variant="primary"
            size="sm"
            label={source === "mail" ? "按此范围同步并核验" : "确认，开始上传本地票据"}
            onClick={handleStart}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
