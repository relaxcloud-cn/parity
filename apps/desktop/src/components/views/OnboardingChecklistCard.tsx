import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ArrowRight, CheckCircle2, Circle, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { Stepper } from "../ui/Stepper";

const DISMISS_KEY = "invoice_agent_onboarding_dismissed";

interface StepItem {
  key: string;
  title: string;
  desc: string;
  tag: string;
  done: boolean;
  cta: string;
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
  const feishuReady = Boolean(desktopStatus.hasFeishuMail);

  if (llmReady && profileReady) return null;

  const completedCore = Number(llmReady) + Number(profileReady);

  const steps: StepItem[] = [
    {
      key: "llm",
      title: "完成大模型配置",
      desc: llmReady
        ? `已就绪${desktopStatus.llmModel ? `（${desktopStatus.llmModel}）` : ""}`
        : "支持自动识别本地模型服务或配置兼容接口密钥",
      tag: "必选",
      done: llmReady,
      cta: "去接入",
      onClick: () => setActiveNav("settings"),
    },
    {
      key: "profile",
      title: "完善报销人与开票抬头",
      desc: profileReady
        ? `已建档：${name}`
        : "用于打印贴票单签名及国内发票税号校验（海外报销可留空税号）",
      tag: "推荐",
      done: profileReady,
      cta: "去填写",
      onClick: () => setActiveNav("settings"),
    },
    {
      key: "feishu",
      title: "连接飞书邮箱与审批",
      desc: feishuReady
        ? "已连接飞书，可同步飞书邮箱发票与审批模板"
        : "支持本地直传 PDF / OFD；需要时可扫码连接飞书或配置通用邮箱",
      tag: "可选",
      done: feishuReady,
      cta: "去连接",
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
    <Card padding={4} variant="blue">
      <VStack gap={3}>
        <HStack justify="between" align="start" gap={3}>
          <HStack align="start" gap={2}>
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
              <Sparkles className="h-4 w-4" />
            </span>
            <VStack gap={0.5}>
              <HStack align="center" gap={2} wrap="wrap">
                <Text size="base" weight="semibold">
                  首次使用 · 2 分钟完成基础配置
                </Text>
                <Badge variant="info" label={`核心进度 ${completedCore}/2`} />
              </HStack>
              <Text size="xsm" color="secondary">
                完成核心配置后本引导将自动隐藏；之后每次新建报销批次即可直接拖入票据或同步邮箱。
              </Text>
            </VStack>
          </HStack>
          <Button
            variant="ghost"
            size="sm"
            label="暂不提示"
            icon={<X className="h-3.5 w-3.5" />}
            onClick={handleDismiss}
          />
        </HStack>

        <Stepper
          steps={steps.map((s) => ({
            key: s.key,
            label: s.title,
            done: s.done,
            optional: s.tag === "可选",
          }))}
          onSelect={(key) => steps.find((s) => s.key === key)?.onClick()}
        />

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {steps.map((step) => (
            <button key={step.key} type="button" onClick={step.onClick} className="text-left">
              <Card padding={3} variant={step.done ? "green" : "default"}>
                <VStack justify="between" gap={2}>
                  <VStack gap={1}>
                    <HStack justify="between" align="center" gap={2}>
                      <HStack align="center" gap={1.5}>
                        {step.done ? (
                          <CheckCircle2 className="h-4 w-4 text-success" />
                        ) : (
                          <Circle className="h-4 w-4 text-secondary" />
                        )}
                        <Text size="xsm" weight="semibold">
                          {step.title}
                        </Text>
                      </HStack>
                      <Badge
                        variant={
                          step.done ? "success" : step.tag === "必选" ? "warning" : "neutral"
                        }
                        label={step.done ? "已完成" : step.tag}
                      />
                    </HStack>
                    <Text size="xsm" color="secondary">
                      {step.desc}
                    </Text>
                  </VStack>
                  {!step.done && (
                    <HStack align="center" gap={1}>
                      <Text size="xsm" weight="medium" color="accent">
                        {step.cta}
                      </Text>
                      <ArrowRight className="h-3 w-3 text-accent" />
                    </HStack>
                  )}
                </VStack>
              </Card>
            </button>
          ))}
        </div>
      </VStack>
    </Card>
  );
}
