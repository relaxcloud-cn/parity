import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ArrowRight, CheckCircle2, Circle, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

const DISMISS_KEY = "invoice_agent_onboarding_dismissed";

interface StepItem {
  key: string;
  title: string;
  tag: string;
  done: boolean;
  onClick: () => void;
}

export function OnboardingChecklistCard() {
  const { desktopStatus, config, setActiveNav } = useWorkbenchStore();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (!desktopStatus || dismissed) return null;

  const llmReady = Boolean(desktopStatus.hasLlm);
  const name = config?.profile.name.trim() ?? "";
  const profileReady = name.length > 0 && name !== "张三";
  const connectionsReady = Boolean(
    desktopStatus.hasMailSource || desktopStatus.hasFeishuMail || desktopStatus.hasFeishuApproval,
  );

  if (llmReady && profileReady) return null;

  const completedCore = Number(llmReady) + Number(profileReady);

  const steps: StepItem[] = [
    {
      key: "llm",
      title: "配置大模型",
      tag: "必选",
      done: llmReady,
      onClick: () => setActiveNav("settings"),
    },
    {
      key: "profile",
      title: "完善报销人与开票抬头",
      tag: "推荐",
      done: profileReady,
      onClick: () => setActiveNav("settings"),
    },
    {
      key: "connections",
      title: "连接收票邮箱 / 在线审批",
      tag: "可选",
      done: connectionsReady,
      onClick: () => setActiveNav("settings"),
    },
  ];

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // sessionStorage unavailable
    }
  };

  return (
    <Card padding={3} variant="blue">
      <VStack gap={2}>
        <HStack justify="between" align="center" gap={3}>
          <HStack align="center" gap={2}>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-muted text-accent">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <Text size="sm" weight="semibold">
              基础配置
            </Text>
            <Badge variant="info" label={`${completedCore}/2`} />
          </HStack>
          <Button
            variant="ghost"
            size="sm"
            label="暂不提示"
            icon={<X className="h-3.5 w-3.5" />}
            onClick={handleDismiss}
          />
        </HStack>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {steps.map((step) => (
            <button key={step.key} type="button" onClick={step.onClick} className="text-left">
              <Card padding={2} variant={step.done ? "green" : "default"}>
                <HStack justify="between" align="center" gap={2}>
                  <HStack align="center" gap={1.5}>
                    {step.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-secondary" />
                    )}
                    <Text size="xsm" weight="medium">
                      {step.title}
                    </Text>
                  </HStack>
                  <HStack align="center" gap={1}>
                    <Badge
                      variant={step.done ? "success" : step.tag === "必选" ? "warning" : "neutral"}
                      label={step.done ? "已完成" : step.tag}
                    />
                    {!step.done && <ArrowRight className="h-3 w-3 shrink-0 text-secondary" />}
                  </HStack>
                </HStack>
              </Card>
            </button>
          ))}
        </div>
      </VStack>
    </Card>
  );
}
