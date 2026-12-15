"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { currentAssistantReturnPath, setAssistantReturn } from "@/lib/assistant-return";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";

/**
 * The accessible name for a markdown table in the model's answer (audit R4-D5): a
 * screen-reader user navigating by table must be able to tell it apart from the
 * app's own data tables. The name is localized.
 */

/** Only links that go somewhere safe are made clickable. */
const SAFE_HREF = /^(https?:\/\/|\/(?!\/))/i;

/**
 * Strict match for an import review link (`/transactions/import/<uuid>`, or the exact same
 * path on the app's own origin with no query or hash). Model output is untrusted, so every
 * other URL stays a `target="_blank"` external-style link.
 */
const REVIEW_PATH_RE =
  /^\/transactions\/import\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function matchImportReviewHref(href: string): { importId: string; path: string } | null {
  if (href.startsWith("/") && !href.startsWith("//")) {
    const match = REVIEW_PATH_RE.exec(href);
    return match ? { importId: match[1], path: href } : null;
  }
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(href);
    if (url.origin !== window.location.origin || url.search || url.hash) return null;
    const match = REVIEW_PATH_RE.exec(url.pathname);
    return match ? { importId: match[1], path: url.pathname } : null;
  } catch {
    return null;
  }
}

/**
 * The assistant's answers are model output, i.e. untrusted: raw HTML is never rendered, and
 * images are dropped entirely — a markdown image would make the browser fetch an arbitrary
 * URL the moment the answer appears, which is a data-exfiltration channel for a prompt-injected
 * model. Links open in a new tab with no referrer and only for http(s)/relative targets,
 * except exact import-review links which navigate in-app.
 */
const components: Components = {
  img: () => null,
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

export function AssistantMarkdown({
  text,
  docked,
  onLeave,
}: {
  text: string;
  /** The desktop dock: the page stays beside it, so navigating leaves the dock open. */
  docked?: boolean;
  /** Close the phone page before navigating away from it. */
  onLeave?: () => void;
}) {
  const t = useTranslations("A11y");
  const router = useRouter();
  const tableLabel = t("table");
  const leave = () => {
    if (docked) return;
    suppressNextHistoryBack();
    onLeave?.();
  };
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        ...components,
        a: ({ href, children }) => {
          if (!href || !SAFE_HREF.test(href)) return <span>{children}</span>;
          const review = matchImportReviewHref(href);
          if (review) {
            return (
              <a
                href={review.path}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  leave();
                  setAssistantReturn(review.importId, currentAssistantReturnPath());
                  router.push(review.path);
                }}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {children}
              </a>
            );
          }
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              referrerPolicy="no-referrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              {children}
            </a>
          );
        },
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
