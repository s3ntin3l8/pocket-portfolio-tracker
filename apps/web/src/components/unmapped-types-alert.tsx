import { getTranslations } from "next-intl/server";
import { AlertTriangle, ChevronRight } from "lucide-react";
import type { UnmappedEventType } from "@portfolio/api-client";

/**
 * Safety net: warns when a sync source (Trade Republic) emitted event types we don't yet
 * classify — they're excluded from balances until mapped, so a gap is self-announcing rather
 * than buried in an import's errors. Server component; the raw debug payload sits behind a
 * native <details> toggle (no client JS). Renders nothing when there are no unmapped types.
 */
export async function UnmappedTypesAlert({
  types,
  owner,
}: {
  types: UnmappedEventType[];
  /** The account the events belong to (admin view across users). */
  owner?: string;
}) {
  if (!types.length) return null;
  const t = await getTranslations("unmappedTypes");
  return (
    <div role="alert" className="rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-2">
          <p className="text-body font-medium">{t("title", { count: types.length })}</p>
          {owner ? (
            <p className="text-body-sm font-medium">{t("owner", { email: owner })}</p>
          ) : null}
          <p className="text-body-sm text-muted-foreground">
            {t(owner ? "ownerDescription" : "description")}
          </p>
          <ul className="space-y-1.5 text-body-sm">
            {types.map((x) => (
              <li key={`${x.code}:${x.eventType ?? x.message}`}>
                <span className="font-mono font-medium">{x.eventType ?? t("unparseable")}</span>{" "}
                <span className="text-muted-foreground">× {x.count}</span>
                <details className="group mt-0.5">
                  <summary className="flex min-h-hit cursor-pointer list-none items-center gap-1 text-body-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <ChevronRight
                      aria-hidden
                      className="size-4 shrink-0 transition-transform group-open:rotate-90"
                    />
                    {t("debug")}
                  </summary>
                  <pre className="mt-1 overflow-x-auto rounded-tile bg-muted p-2 text-body-sm">
                    {JSON.stringify(
                      { code: x.code, message: x.message, lastSeen: x.lastSeen, sample: x.sample },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
