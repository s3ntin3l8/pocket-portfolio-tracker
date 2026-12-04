"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";

/**
 * The accessible name for a markdown table in the model's answer (audit R4-D5): a
 * screen-reader user navigating by table must be able to tell it apart from the
 * app's own data tables. The name is localized.
 */

/** Only links that go somewhere safe are made clickable. */
const SAFE_HREF = /^(https?:\/\/|\/(?!\/))/i;

/**
 * The assistant's answers are model output, i.e. untrusted: raw HTML is never rendered, and
 * images are dropped entirely — a markdown image would make the browser fetch an arbitrary
 * URL the moment the answer appears, which is a data-exfiltration channel for a prompt-injected
 * model. Links open in a new tab with no referrer and only for http(s)/relative targets.
 */
const components: Components = {
  img: () => null,
  a: ({ href, children }) =>
    href && SAFE_HREF.test(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        referrerPolicy="no-referrer"
        className="font-medium text-foreground underline underline-offset-4"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>,
  h1: ({ children }) => <p className="mb-1 mt-3 text-body font-semibold first:mt-0">{children}</p>,
  h2: ({ children }) => <p className="mb-1 mt-3 text-body font-semibold first:mt-0">{children}</p>,
  h3: ({ children }) => <p className="mb-1 mt-2 text-body font-medium first:mt-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  code: ({ children }) => (
    <code className="rounded-cell bg-muted px-1 py-0.5 text-body-sm">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-2 overflow-x-auto rounded-tile bg-muted p-3 text-body-sm last:mb-0">
      {children}
    </pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="mb-2 border-l-2 border-line-strong pl-3 text-muted-foreground last:mb-0">
      {children}
    </blockquote>
  ),
  th: ({ children }) => (
    <th className="border-b border-line px-2 py-1.5 text-left font-semibold text-muted-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="tabular border-b border-line px-2 py-1.5">{children}</td>,
};

export function AssistantMarkdown({ text }: { text: string }) {
  const t = useTranslations("A11y");
  const tableLabel = t("table");
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        ...components,
        // The table's accessible name (audit R4-D5) — the model output's own table
        // is named, not just the app's data tables.
        table: ({ children }) => (
          <div className="mb-2 overflow-x-auto last:mb-0">
            <table aria-label={tableLabel} className="w-full border-collapse text-body-sm">
              {children}
            </table>
          </div>
        ),
      }}
      skipHtml
    >
      {text}
    </ReactMarkdown>
  );
}
