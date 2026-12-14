import type { ReactNode } from "react";
import { parseMarkdown, SIGNATURE_TOKEN, type Inline } from "@/lib/markdown";

function Runs({ content, signature }: { content: Inline[]; signature?: string }) {
  return content.map((c, i) => {
    const parts = c.text.split(SIGNATURE_TOKEN).flatMap((part, j) => [
      ...(j > 0
        ? [
            signature ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a remote image
              <img key={`sig-${j}`} src={signature} alt="Signature" className="inline-block h-12 w-36 object-contain align-middle" />
            ) : null,
          ]
        : []),
      part,
    ]);
    return c.bold ? <strong key={i} className="font-semibold">{parts}</strong> : <span key={i}>{parts}</span>;
  });
}

/** An exam sheet with a red margin rule. Shows a completed copy, the original text, or a placeholder. */
export function Paper({
  markdown,
  signature,
  text,
  children,
}: {
  markdown?: string;
  /** Signature image shown where the document has the signature placeholder. */
  signature?: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <article className="mx-auto w-full max-w-[720px] rounded-[18px] border border-hairline bg-sheet px-8 py-10 text-[17px] leading-[1.47] text-ink sm:px-12">
      {markdown !== undefined ? (
        <MarkdownBody source={markdown} signature={signature} />
      ) : text !== undefined ? (
        <div className="whitespace-pre-wrap text-[17px] leading-7 text-ink">{text}</div>
      ) : (
        children
      )}
    </article>
  );
}

function MarkdownBody({ source, signature }: { source: string; signature?: string }) {
  return parseMarkdown(source).map((block, i) => {
    if (block.type === "heading") {
      const cls =
        block.level === 1
          ? "mb-5 font-display text-[28px] font-semibold leading-[1.14]"
          : block.level === 2
            ? "mb-2 mt-8 text-[21px] font-semibold leading-[1.19]"
            : "mb-1 mt-6 text-[17px] font-semibold leading-7";
      const Tag = (["h2", "h3", "h4"] as const)[block.level - 1];
      return (
        <Tag key={i} className={cls}>
          <Runs content={block.content} signature={signature} />
        </Tag>
      );
    }
    if (block.type === "paragraph") {
      return (
        <p key={i} className="mb-3">
          <Runs content={block.content} signature={signature} />
        </p>
      );
    }
    const List = block.ordered ? "ol" : "ul";
    return (
      <List key={i} className={`mb-3 space-y-1 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}>
        {block.items.map((item, j) => (
          <li key={j}>
            <Runs content={item} signature={signature} />
          </li>
        ))}
      </List>
    );
  });
}
