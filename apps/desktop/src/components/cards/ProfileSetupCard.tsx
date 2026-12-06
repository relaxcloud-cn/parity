import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { UserCheck } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function ProfileSetupCard({ card, onAction }: Props) {
  const [name, setName] = useState(String(card.payload.name ?? ""));
  const [department, setDepartment] = useState(String(card.payload.department ?? ""));
  const [title, setTitle] = useState(String(card.payload.title ?? ""));
  const [buyerName, setBuyerName] = useState(String(card.payload.buyerName ?? ""));
  const [buyerTaxId, setBuyerTaxId] = useState(String(card.payload.buyerTaxId ?? ""));
  const [homeCity, setHomeCity] = useState(String(card.payload.homeCity ?? ""));
  const [projectMappings, setProjectMappings] = useState(
    String(card.payload.projectMappings ?? ""),
  );

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack align="center" gap={1.5}>
          <UserCheck className="h-4 w-4 text-accent" />
          <Text size="sm" weight="semibold">
            {card.title}
          </Text>
        </HStack>
        <Text size="xsm" color="secondary">
          用于自动填充报销贴票单签名栏、校验国内发票抬头，以及区分日常交通与差旅。国外报销仅需收据时，公司抬头与税号可留空。
        </Text>

        <div className="grid grid-cols-3 gap-2">
          <TextInput
            label="报销人姓名"
            isLabelHidden
            size="sm"
            value={name}
            onChange={setName}
            placeholder="报销人姓名"
          />
          <TextInput
            label="所属部门"
            isLabelHidden
            size="sm"
            value={department}
            onChange={setDepartment}
            placeholder="所属部门"
          />
          <TextInput
            label="职务"
            isLabelHidden
            size="sm"
            value={title}
            onChange={setTitle}
            placeholder="职务"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <TextInput
            label="国内公司开票抬头"
            isLabelHidden
            size="sm"
            value={buyerName}
            onChange={setBuyerName}
            placeholder="国内公司开票抬头（国外收据可留空）"
          />
          <TextInput
            label="纳税人识别号"
            isLabelHidden
            size="sm"
            value={buyerTaxId}
            onChange={setBuyerTaxId}
            placeholder="纳税人识别号（国外收据可留空）"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <TextInput
            label="常驻办公城市"
            isLabelHidden
            size="sm"
            value={homeCity}
            onChange={setHomeCity}
            placeholder="常驻办公城市（如：北京）"
          />
          <TextInput
            label="出差城市与项目对应"
            isLabelHidden
            size="sm"
            value={projectMappings}
            onChange={setProjectMappings}
            placeholder="出差城市与项目对应（选填）"
          />
        </div>

        <HStack justify="end">
          <Button
            variant="primary"
            size="sm"
            label="保存报销档案与偏好"
            onClick={() =>
              onAction(
                {
                  card_id: card.card_id,
                  action: "save_profile_config",
                  payload: {
                    name,
                    department,
                    title,
                    buyerName,
                    buyerTaxId,
                    homeCity,
                    projectMappings,
                  },
                },
                "已保存报销档案与偏好",
              )
            }
          />
        </HStack>
      </VStack>
    </Card>
  );
}
