import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface Props {
  content: string;
  streaming?: boolean | undefined;
}

export function MarkdownContent({ content, streaming }: Props) {
  return (
    <div className="apple-md text-[13px] leading-[1.7] text-[#1d1d1f]">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-3 mb-2 text-[15px] font-semibold tracking-[-0.01em] text-[#1d1d1f] first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 mb-1.5 text-[14px] font-semibold tracking-[-0.01em] text-[#1d1d1f] first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 mb-1 text-[13px] font-semibold text-[#1d1d1f] first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
          ul: ({ children }) => (
            <ul className="mb-2.5 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-2.5 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-[1.65] text-[#2c2c2e]">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#1d1d1f]">{children}</strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2.5 border-l-2 border-[#0071e3]/40 pl-3 text-[#6e6e73]">
              {children}
            </blockquote>
          ),
          code: ({ children, className }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return (
                <code className="block overflow-x-auto rounded-xl bg-[#f5f5f7] p-3 font-mono text-[11.5px] leading-relaxed text-[#1d1d1f]">
                  {children}
                </code>
              );
            }
            return (
              <code className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-[#1d1d1f]">
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-xl border border-black/[0.08] bg-white">
              <table className="w-full border-collapse text-left text-[12px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-black/[0.06] bg-[#f5f5f7]/90 text-[11.5px] font-semibold text-[#424245]">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-black/[0.05]">{children}</tbody>
          ),
          th: ({ children }) => <th className="px-3 py-2 font-semibold">{children}</th>,
          td: ({ children }) => (
            <td className="apple-num px-3 py-2 align-top text-[#2c2c2e]">{children}</td>
          ),
          hr: () => <hr className="my-3 border-black/[0.06]" />,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[#0071e3] underline-offset-2 hover:underline"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </Markdown>
      {streaming && (
        <span className="ml-1 inline-block h-[14px] w-[2px] animate-pulse rounded-full bg-[#0071e3] align-middle" />
      )}
    </div>
  );
}
