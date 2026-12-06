import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckCircle2, FileCheck2, Plus } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { BatchCard } from "./BatchCard";
import { OnboardingChecklistCard } from "./OnboardingChecklistCard";

export function BatchesHomeView() {
  const {
    sessions,
    activeThreadId,
    reimbursedLedger,
    openBatch,
    createNewSession,
    renameSession,
    settleSession,
    deleteSession,
    setActiveNav,
  } = useWorkbenchStore();
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async () => {
    setSubmitting(true);
    try {
      await createNewSession(newTitle.trim() || undefined);
      setNewTitle("");
      setCreating(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-5 overflow-y-auto px-2 py-2 pb-8">
      <HStack justify="between" align="end" gap={3} wrap="wrap">
        <VStack gap={1}>
          <Text size="xl" weight="semibold">
            我的报销批次
          </Text>
          <Text size="sm" color="secondary">
            每个报销批次独立归集票据、核验对话与贴票单；已报销记录在全局台账中共享防重。
          </Text>
        </VStack>

        <button
          type="button"
          onClick={() => setActiveNav("approvals")}
          className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 hover:bg-muted"
        >
          <FileCheck2 className="h-3.5 w-3.5 text-success" />
          <Text size="xsm" weight="medium">
            已报销共享台账
          </Text>
          <Badge variant="success" label={String(reimbursedLedger.length)} />
        </button>
      </HStack>

      <OnboardingChecklistCard />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="group flex min-h-[168px] flex-col rounded-lg border border-dashed border-[var(--color-border-emphasized)] bg-card/65 p-4 transition-colors hover:border-accent hover:bg-card">
          {!creating ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex h-full min-h-[136px] w-full flex-col items-center justify-center gap-2.5 text-center"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-muted text-accent transition-colors group-hover:bg-accent-bg group-hover:text-on-accent">
                <Plus className="h-4 w-4" />
              </span>
              <VStack align="center" gap={0.5}>
                <Text size="base" weight="semibold">
                  新建报销批次
                </Text>
                <Text size="xsm" color="secondary">
                  如「2026年12月出差报销」「日常报销」
                </Text>
              </VStack>
            </button>
          ) : (
            <VStack justify="between" gap={3} className="h-full min-h-[136px]">
              <VStack gap={2}>
                <Text size="sm" weight="semibold">
                  新建报销批次
                </Text>
                <TextInput
                  label="批次名称"
                  isLabelHidden
                  size="sm"
                  value={newTitle}
                  onChange={setNewTitle}
                  onEnter={() => void handleCreate()}
                  placeholder="输入批次名称（留空自动按年月命名）"
                />
              </VStack>
              <HStack justify="end" gap={2}>
                <Button
                  variant="ghost"
                  size="sm"
                  label="取消"
                  onClick={() => {
                    setCreating(false);
                    setNewTitle("");
                  }}
                />
                <Button
                  variant="primary"
                  size="sm"
                  label="创建并进入"
                  isDisabled={submitting}
                  icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleCreate()}
                />
              </HStack>
            </VStack>
          )}
        </div>

        {sessions.map((s) => (
          <BatchCard
            key={s.threadId}
            session={s}
            isCurrent={s.threadId === activeThreadId}
            onOpen={(id) => void openBatch(id)}
            onRename={renameSession}
            onSettle={settleSession}
            onDelete={deleteSession}
          />
        ))}
      </div>
    </div>
  );
}
