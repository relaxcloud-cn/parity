import { Button } from "@astryxdesign/core/Button";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DateInput } from "@astryxdesign/core/DateInput";

function toIsoDate(raw: string): ISODateString | undefined {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? (raw as ISODateString) : undefined;
}
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Calendar, FolderUp, Mail } from "lucide-react";

export interface DatePreset {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
}

export function KickoffDateSection({
  presets,
  startDate,
  endDate,
  onStartChange,
  onEndChange,
}: {
  presets: DatePreset[];
  startDate: string;
  endDate: string;
  onStartChange: (v: string) => void;
  onEndChange: (v: string) => void;
}) {
  return (
    <VStack gap={1.5}>
      <HStack align="center" gap={1.5}>
        <Calendar className="h-3.5 w-3.5 text-secondary" />
        <Text size="xsm" weight="medium" color="secondary">
          1. 报销消费时间段
        </Text>
      </HStack>
      <HStack wrap="wrap" gap={1.5}>
        {presets.map((preset) => {
          const active = startDate === preset.startDate && endDate === preset.endDate;
          return (
            <Button
              key={preset.id}
              variant={active ? "primary" : "secondary"}
              size="sm"
              label={preset.label}
              onClick={() => {
                onStartChange(preset.startDate);
                onEndChange(preset.endDate);
              }}
            />
          );
        })}
      </HStack>
      <HStack align="center" gap={2} wrap="wrap">
        <DateInput
          label="起始日期"
          isLabelHidden
          size="sm"
          format="system_date"
          value={toIsoDate(startDate)}
          onChange={(v) => onStartChange(v ?? "")}
        />
        <Text size="xsm" color="secondary">
          至
        </Text>
        <DateInput
          label="截止日期"
          isLabelHidden
          size="sm"
          format="system_date"
          value={toIsoDate(endDate)}
          onChange={(v) => onEndChange(v ?? "")}
        />
      </HStack>
    </VStack>
  );
}

export function KickoffSourceSection({
  hasMail,
  source,
  mailFolder,
  includeInbox,
  onSourceChange,
  onFolderChange,
  onInboxChange,
}: {
  hasMail: boolean;
  source: "mail" | "local";
  mailFolder: string;
  includeInbox: boolean;
  onSourceChange: (v: "mail" | "local") => void;
  onFolderChange: (v: string) => void;
  onInboxChange: (v: boolean) => void;
}) {
  return (
    <VStack gap={1.5}>
      <Text size="xsm" weight="medium" color="secondary">
        2. 本次收票方式
      </Text>
      <HStack wrap="wrap" gap={2}>
        <Button
          variant={source === "mail" ? "primary" : "secondary"}
          size="sm"
          isDisabled={!hasMail}
          label={hasMail ? "从企业邮箱同步" : "企业邮箱未连接"}
          icon={<Mail className="h-3.5 w-3.5" />}
          onClick={() => onSourceChange("mail")}
        />
        <Button
          variant={source === "local" ? "primary" : "secondary"}
          size="sm"
          label="仅处理本地上传 / 图片"
          icon={<FolderUp className="h-3.5 w-3.5" />}
          onClick={() => onSourceChange("local")}
        />
      </HStack>
      {source === "mail" && (
        <HStack wrap="wrap" align="center" gap={3}>
          <HStack align="center" gap={1.5}>
            <Text size="xsm" color="secondary">
              文件夹
            </Text>
            <TextInput
              label="文件夹"
              isLabelHidden
              size="sm"
              width={104}
              value={mailFolder}
              onChange={onFolderChange}
            />
          </HStack>
          <CheckboxInput
            label="同时检索收件箱，避免未归档发票遗漏"
            size="sm"
            value={includeInbox}
            onChange={onInboxChange}
          />
        </HStack>
      )}
    </VStack>
  );
}
