import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, Copy, Sparkles } from "lucide-react";
import { MarkdownContent } from "./MarkdownContent";

interface Props {
  text: string;
  label?: string;
  streaming?: boolean | undefined;
  copied: boolean;
  onCopy: () => void;
}

export function AssistantMessageRow({
  text,
  label = "智能核验助手",
  streaming,
  copied,
  onCopy,
}: Props) {
  return (
    <article className="group space-y-1.5">
      <HStack justify="between" align="center">
        <HStack align="center" gap={1.5}>
          <Sparkles className="h-3 w-3 text-accent" />
          <Text size="xsm" color="secondary">
            {label}
          </Text>
        </HStack>
        {!streaming && text.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            label={copied ? "已复制" : "复制"}
            icon={
              copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />
            }
            onClick={onCopy}
          />
        )}
      </HStack>
      <div className="pl-0.5">
        <MarkdownContent content={text} streaming={streaming} />
      </div>
    </article>
  );
}
