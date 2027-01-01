"use client";

import { useTranslations } from "next-intl";
import type { AdminAuditEntry } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import type { AdminFormat } from "./format";

/** `meta` as plain text, or null when there is nothing to show. */
function metaText(meta: unknown): string | null {
  if (meta === null || meta === undefined) return null;
  const text = JSON.stringify(meta, null, 2);
  return text === "{}" ? null : text;
}

/**
 * The latest admin actions, in the order the API sends them (newest first). `action`, `target` and
 * `meta` are stored strings and JSON: they are only ever rendered as text.
 */
export function AuditSection({ entries, fmt }: { entries: AdminAuditEntry[]; fmt: AdminFormat }) {
  const t = useTranslations("AdminView");
  return (
    <BentoBox title={t("auditTitle")} wrapTitle>
      <p className="-mt-2 text-body text-muted-foreground">{t("auditNote")}</p>
      {entries.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{t("auditEmpty")}</p>
      ) : (
        <ul className="grid">
          {entries.map((e) => {
            const at = new Date(e.at);
            const meta = metaText(e.meta);
            const time = `${fmt.date(at)}, ${fmt.time(at)}`;
            return (
              <li
                key={e.id}
                className="grid min-w-0 gap-x-4 gap-y-1 border-t border-line py-3 text-body-sm tab:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]"
              >
                <time dateTime={e.at} className="tabular text-muted-foreground">
                  {time}
                </time>
                <span className="min-w-0 break-words">
                  <span className="sr-only">{t("auditActor")}: </span>
                  {e.actorEmail ?? e.actorSub}
                </span>
                <span className="min-w-0 break-words font-semibold">
                  <span className="sr-only">{t("auditAction")}: </span>
                  {e.action}
                </span>
                <span className="min-w-0 break-all">
                  <span className="sr-only">{t("auditTarget")}: </span>
                  {e.target}
                </span>
                {meta && (
                  <details className="collapsible min-w-0 tab:col-span-full">
                    <summary
                      aria-label={t("auditDetailsFor", {
                        action: e.action,
                        target: e.target,
                        time,
                      })}
                      className="min-h-hit cursor-pointer py-3 text-muted-foreground hover:text-foreground"
                    >
                      {t("auditDetails")}
                    </summary>
                    <pre className="whitespace-pre-wrap break-words rounded-tile bg-muted p-2 font-mono text-body-sm">
                      {meta}
                    </pre>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </BentoBox>
  );
}
