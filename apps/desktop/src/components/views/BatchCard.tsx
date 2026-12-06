import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ArrowRight, Banknote, Check, Clock, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { SessionSummary } from "../../types/agui";
import { CountUp } from "../ui/CountUp";
import { FolderIcon } from "../ui/FolderIcon";
import { SpotlightCard } from "../ui/SpotlightCard";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${min}`;
}

function getBatchBadge(s: SessionSummary): {
  text: string;
  variant: "success" | "neutral" | "info" | "warning";
} {
  if (s.settledAt) return { text: `已结清 · ${s.settledAt.slice(5)}`, variant: "success" };
  const total = s.invoiceCount ?? 0;
  const submitted = s.submittedCount ?? 0;
  if (total === 0) return { text: "待导入票据", variant: "neutral" };
  if (submitted > 0 && submitted >= total) return { text: "已全部报销", variant: "success" };
  if (submitted > 0) return { text: `已报销 ${submitted}/${total}`, variant: "info" };
  return { text: "准备中", variant: "warning" };
}

function DeleteConfirmBox({
  title,
  submittedCount,
  deleting,
  onCancel,
  onConfirm,
}: {
  title: string;
  submittedCount: number;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-2">
      <Card padding={3} variant="red">
        <VStack gap={2}>
          <span className="text-error">
            <Text size="xsm" weight="semibold" color="inherit">
              确定删除「{title}」？
            </Text>
          </span>
          <Text size="xsm" color="secondary">
            {submittedCount > 0
              ? `未报销草稿将被清除；已报销的 ${submittedCount} 笔记录仍保留在共享台账中。`
              : "将同时移除本批次的对话记录与未报销草稿票据。"}
          </Text>
          <HStack justify="end" gap={1.5}>
            <Button
              variant="ghost"
              size="sm"
              label="取消"
              isDisabled={deleting}
              onClick={onCancel}
            />
            <Button
              variant="destructive"
              size="sm"
              label={deleting ? "删除中…" : "确认删除"}
              isDisabled={deleting}
              onClick={onConfirm}
            />
          </HStack>
        </VStack>
      </Card>
    </div>
  );
}

function BatchCardHeaderActions({
  editing,
  confirmDelete,
  onStartEdit,
  onStartDelete,
}: {
  editing: boolean;
  confirmDelete: boolean;
  onStartEdit: () => void;
  onStartDelete: () => void;
}) {
  if (editing || confirmDelete) return null;
  return (
    <>
      <button
        type="button"
        title="重命名批次"
        onClick={(e) => {
          e.stopPropagation();
          onStartEdit();
        }}
        className="rounded-lg p-1 text-secondary opacity-0 transition-opacity hover:bg-muted hover:text-primary group-hover:opacity-100"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="删除批次"
        onClick={(e) => {
          e.stopPropagation();
          onStartDelete();
        }}
        className="rounded-lg p-1 text-secondary opacity-0 transition-opacity hover:bg-error-muted hover:text-error group-hover:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </>
  );
}

interface BatchCardProps {
  session: SessionSummary;
  isCurrent: boolean;
  onOpen: (threadId: string) => void;
  onRename: (threadId: string, title: string) => Promise<boolean>;
  onSettle: (threadId: string, settled: boolean) => Promise<boolean>;
  onDelete: (threadId: string) => Promise<boolean>;
}

export function BatchCard({
  session,
  isCurrent,
  onOpen,
  onRename,
  onSettle,
  onDelete,
}: BatchCardProps) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const badge = getBatchBadge(session);
  const totalCount = session.invoiceCount ?? 0;
  const confirmedCount = session.confirmedCount ?? 0;
  const submittedCount = session.submittedCount ?? 0;

  const commitRename = async () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== session.title) {
      await onRename(session.threadId, trimmed);
    }
    setEditing(false);
  };

  const commitDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(session.threadId);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <SpotlightCard
        className={
          isCurrent
            ? "rounded-[14px] ring-1 ring-[var(--color-border-blue)] shadow-xs"
            : "rounded-[14px]"
        }
      >
        <Card padding={4} variant="default" minHeight={168}>
          <VStack justify="between" gap={3} className="group h-full min-h-[136px]">
            <div>
              <HStack justify="between" align="start" gap={2}>
                <FolderIcon open={hovered} paperCount={Math.max(1, Math.min(totalCount, 3))} />
                <HStack align="center" gap={1}>
                  <Badge variant={badge.variant} label={badge.text} />
                  <BatchCardHeaderActions
                    editing={editing}
                    confirmDelete={confirmDelete}
                    onStartEdit={() => {
                      setDraft(session.title);
                      setEditing(true);
                    }}
                    onStartDelete={() => setConfirmDelete(true)}
                  />
                </HStack>
              </HStack>

              {confirmDelete ? (
                <DeleteConfirmBox
                  title={session.title}
                  submittedCount={submittedCount}
                  deleting={deleting}
                  onCancel={() => setConfirmDelete(false)}
                  onConfirm={() => void commitDelete()}
                />
              ) : editing ? (
                <HStack align="center" gap={1.5} className="mt-3">
                  <TextInput
                    label="重命名批次"
                    isLabelHidden
                    size="sm"
                    value={draft}
                    onChange={setDraft}
                    onEnter={() => void commitRename()}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    label="保存"
                    icon={<Check className="h-3.5 w-3.5" />}
                    onClick={() => void commitRename()}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    label="取消"
                    icon={<X className="h-3.5 w-3.5" />}
                    onClick={() => setEditing(false)}
                  />
                </HStack>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(session.threadId)}
                  className="mt-3 block w-full text-left"
                >
                  <Text size="base" weight="semibold">
                    {session.title}
                  </Text>
                  <HStack align="center" gap={1} className="mt-1">
                    <Clock className="h-3 w-3 text-secondary" />
                    <Text size="xsm" color="secondary" hasTabularNumbers>
                      更新于 {formatShortDate(session.updatedAt)}
                    </Text>
                  </HStack>
                </button>
              )}
            </div>

            {!confirmDelete && (
              <div className="flex w-full items-center justify-between gap-2 border-t border-border pt-2.5">
                <button
                  type="button"
                  onClick={() => onOpen(session.threadId)}
                  className="flex min-w-0 items-center gap-2 text-left"
                >
                  <Text size="xsm" color="secondary" hasTabularNumbers>
                    {totalCount} 张
                  </Text>
                  {confirmedCount > 0 && (
                    <Text size="xsm" color="accent" hasTabularNumbers>
                      可报 {confirmedCount}
                    </Text>
                  )}
                  {submittedCount > 0 && (
                    <span className="text-success">
                      <Text size="xsm" color="inherit" hasTabularNumbers>
                        已报 {submittedCount}
                      </Text>
                    </span>
                  )}
                </button>
                <HStack align="center" gap={2} className="shrink-0">
                  {(submittedCount > 0 || session.settledAt) && (
                    <Button
                      variant={session.settledAt ? "ghost" : "secondary"}
                      size="sm"
                      label={session.settledAt ? "撤销核销" : "确认到账"}
                      icon={<Banknote className="h-3 w-3" />}
                      onClick={() => void onSettle(session.threadId, !session.settledAt)}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(session.threadId)}
                    className="inline-flex items-center gap-1"
                  >
                    <Text size="sm" weight="semibold" hasTabularNumbers>
                      <CountUp value={session.totalAmountYuan ?? "0.00"} decimals={2} prefix="¥" />
                    </Text>
                    <ArrowRight className="h-3.5 w-3.5 text-secondary" />
                  </button>
                </HStack>
              </div>
            )}
          </VStack>
        </Card>
      </SpotlightCard>
    </div>
  );
}
