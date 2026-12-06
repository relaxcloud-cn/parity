import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { FileArchive, Printer } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function PrintPacketCard({ card, onAction }: Props) {
  const [layout, setLayout] = useState<"2-up" | "1-up">("2-up");
  const [interleaved, setInterleaved] = useState(true);

  return (
    <Card padding={4} variant="green">
      <VStack gap={3}>
        <HStack justify="between" align="center">
          <HStack align="center" gap={1.5}>
            <Printer className="h-4 w-4 text-success" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          <Badge variant="success" label={`合计 ¥${String(card.payload.totalYuan ?? "0.00")}`} />
        </HStack>

        <HStack gap={4} wrap="wrap">
          <Text size="xsm" color="secondary" hasTabularNumbers>
            日常费用 {String(card.payload.dailyCount ?? 0)} 份
          </Text>
          <Text size="xsm" color="secondary" hasTabularNumbers>
            差旅费用 {String(card.payload.travelCount ?? 0)} 份
          </Text>
          <Text size="xsm" color="secondary" hasTabularNumbers>
            业务招待费 {String(card.payload.entertainmentCount ?? 0)} 份
          </Text>
        </HStack>

        <HStack wrap="wrap" gap={2}>
          <Button
            variant="secondary"
            size="sm"
            label={`拼版：${layout === "2-up" ? "A4 每页两张（推荐）" : "A4 每页一张"}`}
            onClick={() => setLayout(layout === "2-up" ? "1-up" : "2-up")}
          />
          <Button
            variant="secondary"
            size="sm"
            label={`装订：${interleaved ? "按贴票单穿插对应票据" : "先贴票单后附全部票据"}`}
            onClick={() => setInterleaved(!interleaved)}
          />
        </HStack>

        <HStack wrap="wrap" gap={2}>
          <Button
            variant="primary"
            size="sm"
            label="预览贴票单"
            onClick={() =>
              onAction(
                {
                  card_id: card.card_id,
                  action: "preview_sheet",
                  payload: { layout, interleaved },
                },
                "已开启贴票单预览",
              )
            }
          />
          <Button
            variant="secondary"
            size="sm"
            label="导出明细与归档"
            icon={<FileArchive className="h-3.5 w-3.5" />}
            onClick={() =>
              onAction(
                { card_id: card.card_id, action: "export_zip", payload: { layout, interleaved } },
                "已导出明细与票据归档",
              )
            }
          />
        </HStack>
      </VStack>
    </Card>
  );
}
