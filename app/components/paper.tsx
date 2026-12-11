import type { ReactNode } from "react";
import { parseMarkdown, type Inline } from "@/lib/markdown";

function Runs({ content }: { content: Inline[] }) {
  return content.map((c, i) => (c.bold ? <strong key={i} className="font-semibold">{c.text}</strong> : c.text));
}

/** An exam sheet with a red margin rule. Shows a completed copy, the original text, or a placeholder. */
export function Paper({
  markdown,
  text,
  children,
}: {
  markdown?: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <article className="relative mx-auto min-h-[640px] w-full max-w-[720px] rounded-[4px] bg-sheet py-12 pl-16 pr-10 font-serif text-[16px] leading-7 text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05),0_8px_24px_rgba(0,0,0,0.06)] sm:pl-20 sm:pr-14">
      <div aria-hidden="true" className="absolute inset-y-0 left-11 w-px bg-margin/45 sm:left-14" />
      {markdown !== undefined ? (
        <MarkdownBody source={markdown} />
      ) : text !== undefined ? (
        <div className="whitespace-pre-wrap text-[15px] leading-7 text-ink">{text}</div>
      ) : (
        children
      )}
    </article>
  );
}

function MarkdownBody({ source }: { source: string }) {
  return parseMarkdown(source).map((block, i) => {
    if (block.type === "heading") {
      const cls =
        block.level === 1
          ? "mb-5 text-[26px] font-medium leading-8"
          : block.level === 2
            ? "mb-2 mt-8 text-[19px] font-medium leading-7"
            : "mb-1 mt-6 text-[17px] font-medium leading-7";
      const Tag = (["h2", "h3", "h4"] as const)[block.level - 1];
      return (
        <Tag key={i} className={cls}>
          <Runs content={block.content} />
        </Tag>
      );
    }
    if (block.type === "paragraph") {
      return (
        <p key={i} className="mb-3">
          <Runs content={block.content} />
        </p>
      );
    }
    const List = block.ordered ? "ol" : "ul";
    return (
      <List key={i} className={`mb-3 space-y-1 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}>
        {block.items.map((item, j) => (
          <li key={j}>
            <Runs content={item} />
          </li>
        ))}
      </List>
    );
  });
}
