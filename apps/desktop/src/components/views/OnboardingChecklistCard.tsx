import { ArrowRight, CheckCircle2, Circle, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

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

  // 核心项（智能引擎 + 报销人档案）均就绪时自动隐藏，保持首页纯净
  if (llmReady && profileReady) return null;

  const completedCore = Number(llmReady) + Number(profileReady);

  const steps: StepItem[] = [
    {
      key: "llm",
      title: "接入智能核验引擎",
      desc: llmReady
        ? `已就绪${desktopStatus.llmModel ? `（${desktopStatus.llmModel}）` : ""}`
        : "支持自动探测本机网关或填写 OpenAI 兼容 API Key",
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
        ? "已连接飞书，可自动同步邮箱发票与审批模板"
        : "不连飞书也可直接拖入本地 PDF / OFD；需要时支持网页一键开通并扫码",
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
    <section className="apple-surface rounded-[20px] border border-[#0071e3]/20 bg-gradient-to-br from-white via-white to-[#f5f9ff] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#1d1d1f]">
                首次使用 · 2 分钟完成基础配置
              </h2>
              <span className="apple-num rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0071e3]">
                核心进度 {completedCore}/2
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#6e6e73]">
              完成核心配置后本引导将自动隐藏；之后每次新建报销批次即可直接拖入票据或同步邮箱。
            </p>
          </div>
        </div>
        <button
          type="button"
          title="本次暂不提示"
          onClick={handleDismiss}
          className="rounded-full p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {steps.map((step) => (
          <button
            key={step.key}
            type="button"
            onClick={step.onClick}
            className={`apple-ease group flex flex-col justify-between rounded-2xl border p-3.5 text-left ${
              step.done
                ? "border-[#34c759]/25 bg-[#f4fbf6]/75"
                : "border-black/[0.07] bg-white hover:border-[#0071e3]/35 hover:shadow-xs"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1d1d1f]">
                  {step.done ? (
                    <CheckCircle2 className="h-4 w-4 text-[#1d7a36]" />
                  ) : (
                    <Circle className="h-4 w-4 text-[#c7c7cc]" />
                  )}
                  {step.title}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    step.done
                      ? "bg-[#34c759]/15 text-[#1d7a36]"
                      : step.tag === "必选"
                        ? "bg-[#ff9500]/15 text-[#b25000]"
                        : "bg-black/[0.05] text-[#6e6e73]"
                  }`}
                >
                  {step.done ? "已完成" : step.tag}
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#6e6e73]">{step.desc}</p>
            </div>

            {!step.done && (
              <div className="mt-2.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0071e3] group-hover:translate-x-0.5">
                <span>{step.cta}</span>
                <ArrowRight className="h-3 w-3" />
              </div>
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
