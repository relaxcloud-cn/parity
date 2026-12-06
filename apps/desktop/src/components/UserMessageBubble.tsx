import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ArrowRightLeft, FileText, ReceiptText } from "lucide-react";
import { parseUserMessageDisplay } from "../lib/invoiceMentions";
import type { UploadedAttachment } from "../types/agui";

interface UserMessageBubbleProps {
  text: string;
  attachments?: UploadedAttachment[];
  onInspectInvoice: (id: string) => void;
}

const INLINE_MENTION_RE = /(@[^\s@()]+\(¥[\d,.]+\))/g;

function renderHighlightedUserText(text: string) {
  const parts = text.split(INLINE_MENTION_RE);
  return parts.map((part, idx) => {
    if (part.startsWith("@") && part.includes("(¥") && part.endsWith(")")) {
      return (
        <span
          key={`${idx}_${part}`}
          className="mx-0.5 inline-flex items-center rounded-md border border-border bg-surface px-1.5 py-0.5 text-xs font-medium text-accent"
        >
          {part}
        </span>
      );
    }
    return <span key={`${idx}_${part.slice(0, 12)}`}>{part}</span>;
  });
}

export function UserMessageBubble({ text, attachments, onInspectInvoice }: UserMessageBubbleProps) {
  const parsed = parseUserMessageDisplay(text);

  return (
    <div className="flex flex-col items-end gap-1.5">
      {attachments && attachments.length > 0 && (
        <div className="flex max-w-[82%] flex-wrap justify-end gap-1.5">
          {attachments.map((att) =>
            att.isImage ? (
              <a
                key={att.path}
                href={att.url}
                target="_blank"
                rel="noreferrer"
                className="overflow-hidden rounded-xl border border-border bg-card"
              >
                <img
                  src={att.url}
                  alt={att.filename}
                  className="max-h-36 max-w-[180px] object-cover"
                />
              </a>
            ) : (
              <a
                key={att.path}
                href={att.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-surface"
              >
                <FileText className="h-3.5 w-3.5 text-accent" />
                <span className="max-w-[160px] truncate">{att.filename}</span>
              </a>
            ),
          )}
        </div>
      )}

      {(parsed.mentions.length > 0 || parsed.isSubstituteImport) && (
        <div className="flex max-w-[82%] flex-wrap justify-end gap-1.5">
          {parsed.isSubstituteImport && (
            <Badge
              variant="purple"
              label="作为替票导入"
              icon={<ArrowRightLeft className="h-3 w-3" />}
            />
          )}
          {parsed.mentions.map((m, idx) => (
            <button
              key={m.id ?? `${m.vendor}_${idx}`}
              type="button"
              disabled={!m.id}
              onClick={() => {
                if (m.id) onInspectInvoice(m.id);
              }}
              title={m.id ? "点击在右侧查看该票据" : undefined}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-primary hover:border-accent disabled:cursor-default"
            >
              <HStack align="center" gap={1.5}>
                <ReceiptText className="h-3 w-3 shrink-0 text-accent" />
                <span className="max-w-[180px] truncate font-medium">{m.vendor}</span>
                {m.amountYuan && (
                  <span className="tabular-nums text-secondary">¥{m.amountYuan}</span>
                )}
              </HStack>
            </button>
          ))}
        </div>
      )}

      {parsed.text && (
        <div className="max-w-[82%]">
          <Card padding={3} variant="blue">
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-primary">
              <Text size="sm">{renderHighlightedUserText(parsed.text)}</Text>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
