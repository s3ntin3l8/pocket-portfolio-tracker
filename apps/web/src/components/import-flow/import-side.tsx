"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronRight, FileText, Image as ImageIcon, RefreshCw, Sheet } from "lucide-react";
import type { ImportRecord, IbkrConnection, TrConnection } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { DepotCode } from "@/components/depot-code";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { useApiClient } from "@/lib/api";
import { trRenewState } from "@/lib/tr-renew";
import { formatSyncDate } from "@/components/accounts/format";
import { parserToSourceType } from "@/lib/source-style";
import type { ImportTargetPortfolio } from "./types";

export type SidePortfolio = ImportTargetPortfolio & { depotCode?: DepotCodeValue };

/** A sync parser's draft import is the sync's own "needs attention" state (Accounts shows it),
 *  not a file waiting for review (`import-history/utils.ts`). */
const SYNC_PARSERS = new Set(["pytr", "ibkr"]);

/** Earlier imports still in draft, newest first: what `/transactions/import/<id>` reviews. */
export function waitingImports(rows: ImportRecord[], exclude: ReadonlySet<string>): ImportRecord[] {
  return rows.filter(
    (r) => r.status === "draft" && r.count > 0 && !SYNC_PARSERS.has(r.parser) && !exclude.has(r.id),
  );
}

const MAX_WAITING_ROWS = 5;

const ROW =
  "flex min-h-hit items-center gap-3 border-t border-border py-2 first-of-type:border-t-0 tab:min-h-[3.4rem]";

/** The file's kind from its name, else from the parser tag (`tr-csv`, `dkb-pdf`, …): an import
 *  made before filenames were stored has none. */
function KindIcon({ name, parser }: { name: string | null; parser: string | null }) {
  const lower = (name ?? "").toLowerCase();
  const tag = parser ?? "";
  const csv = name ? lower.endsWith(".csv") : /csv|coinbase|^dkb$|^generic$/.test(tag);
  const pdf = name ? lower.endsWith(".pdf") : /pdf/.test(tag);
  const Icon = csv ? Sheet : pdf ? FileText : ImageIcon;
  return <Icon className="size-[1.15rem] shrink-0" strokeWidth={1.6} aria-hidden />;
}

/**
 * "Waiting for review" (STRUCTURE-add §C): earlier imports still in draft, each a link to its
 * review page. Reads `GET /imports`; renders nothing when there are none or the list failed.
 */
export function WaitingForReview({
  portfolios,
  exclude,
  onOpen,
}: {
  portfolios: SidePortfolio[];
  /** Imports this queue made, which show as its own rows instead. */
  exclude: ReadonlySet<string>;
  /** Leaves the overlay for the review page. */
  onOpen: (href: string) => void;
}) {
  const t = useTranslations("Import.workspace");
  const ts = useTranslations("Transactions");
  const locale = useLocale();
  const api = useApiClient();
  const [rows, setRows] = useState<ImportRecord[] | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listImports()
      .then((list) => active && setRows(list))
      .catch(() => active && setRows([]));
    return () => {
      active = false;
    };
  }, [api]);

  const waiting = waitingImports(rows ?? [], exclude);
  if (waiting.length === 0) return null;
  const drafts = waiting.reduce((n, r) => n + r.count, 0);
  const byId = new Map(portfolios.map((p) => [p.id, p]));

  return (
    <section aria-labelledby="import-waiting" className="grid gap-0.5">
      <h2 id="import-waiting" className="text-body font-medium">
        {t("waiting.title")}
      </h2>
      <p className="pb-1 text-body-sm text-muted-foreground">
        {t("waiting.summary", { drafts, imports: waiting.length })}
      </p>
      <ul>
        {waiting.slice(0, MAX_WAITING_ROWS).map((r) => {
          const depot = r.portfolioId ? byId.get(r.portfolioId) : undefined;
          const source = parserToSourceType(r.parser);
          const name =
            r.originalFilename ??
            (ts.has(`sources.${source}`) ? ts(`sources.${source}`) : ts("sourcesOther"));
          const href = `/transactions/import/${r.id}`;
          return (
            <li key={r.id} className={ROW}>
              <Link
                href={href}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  onOpen(href);
                }}
                className="-mx-1 flex min-h-hit min-w-0 flex-1 items-center gap-3 rounded-tile px-1 outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring"
              >
                <KindIcon name={r.originalFilename} parser={r.parser} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-body">{name}</span>
                  <span className="truncate text-body-sm text-muted-foreground">
                    {[depot?.name, formatSyncDate(r.createdAt, locale)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap text-body font-medium">
                  {t("waiting.drafts", { count: r.count })}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Broker = {
  key: "tr" | "ibkr";
  name: string;
  connection: TrConnection | IbkrConnection;
};

/**
 * "Broker sync" (STRUCTURE-add §C): the existing Trade Republic and Interactive Brokers
 * connections, in their existing states. Connected: "Sync now" (the same call and toast as the
 * depot page's). Expired or failed: "Renew login", which opens the depot page's connection box
 * (the existing renew flow). Not connected: only the link to Settings. A connection that could
 * not be loaded is left out; nothing here blocks the import.
 */
export function BrokerSync({
  portfolios,
  onOpen,
}: {
  portfolios: SidePortfolio[];
  onOpen: (href: string) => void;
}) {
  const t = useTranslations("Import.workspace");
  const ttr = useTranslations("TradeRepublic");
  const tib = useTranslations("InteractiveBrokers");
  const tImport = useTranslations("Import");
  const locale = useLocale();
  const api = useApiClient();
  const [tr, setTr] = useState<TrConnection | null>(null);
  const [ibkr, setIbkr] = useState<IbkrConnection | null>(null);
  const [started, setStarted] = useState<Set<Broker["key"]>>(new Set());

  useEffect(() => {
    let active = true;
    api
      .getTrConnection()
      .then((c) => active && setTr(c))
      .catch(() => undefined);
    api
      .getIbkrConnection()
      .then((c) => active && setIbkr(c))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  const brokers: Broker[] = [];
  if (tr && tr.status !== "disconnected" && tr.portfolioId)
    brokers.push({ key: "tr", name: "Trade Republic", connection: tr });
  if (ibkr && ibkr.status !== "disconnected" && ibkr.portfolioId)
    brokers.push({ key: "ibkr", name: "Interactive Brokers", connection: ibkr });
  const byId = new Map(portfolios.map((p) => [p.id, p]));

  function sync(key: Broker["key"]) {
    setStarted((s) => new Set(s).add(key));
    const call = key === "tr" ? api.syncTr() : api.syncIbkr();
    void call
      .then(() => toast.success((key === "tr" ? ttr : tib)("syncQueued")))
      .catch(() => {
        setStarted((s) => {
          const next = new Set(s);
          next.delete(key);
          return next;
        });
        toast.error(tImport("errors.generic"));
      });
  }

  const settingsHref = "/settings/maintenance";

  return (
    // `data-import-sync`: the visual scenes mask it (the demo's connections differ between runs).
    <section aria-labelledby="import-sync" data-import-sync className="grid gap-0.5">
      <h2 id="import-sync" className="pb-1 text-body font-medium">
        {t("sync.title")}
      </h2>
      {brokers.length > 0 && (
        <ul>
          {brokers.map(({ key, name, connection }) => {
            const depotHref = `/accounts/depot/${connection.portfolioId}#connection`;
            const renew = key === "tr" ? trRenewState(connection as TrConnection) !== null : false;
            const expired = renew || connection.status === "expired";
            const failed = connection.status === "error";
            const awaiting = connection.status === "awaiting_2fa" && !renew;
            const syncing = connection.syncing || started.has(key);
            const date = formatSyncDate(connection.lastSyncAt, locale);
            const state = syncing
              ? t("sync.syncing")
              : expired
                ? date
                  ? t("sync.expired", { date })
                  : t("sync.expiredNever")
                : failed
                  ? t("sync.error")
                  : awaiting
                    ? t("sync.awaiting")
                    : date
                      ? t("sync.synced", { date })
                      : t("sync.neverSynced");
            // The depot's code goes with the depot's own name; the broker names the connection.
            const depot = byId.get(connection.portfolioId!);
            return (
              <li key={key} className={ROW}>
                <span className="grid min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2 text-body">
                    {depot?.depotCode && (
                      <DepotCode code={depot.depotCode} size="sm" className="shrink-0" />
                    )}
                    <span className="truncate">{depot?.name ?? name}</span>
                  </span>
                  <span className="text-body-sm text-muted-foreground" data-sync-state>
                    {depot ? `${name} · ${state}` : state}
                  </span>
                </span>
                {expired || failed || awaiting ? (
                  <Button asChild variant="outline" size="sm" className="shrink-0 min-h-hit">
                    <Link
                      href={depotHref}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        onOpen(depotHref);
                      }}
                    >
                      {expired || failed ? t("sync.renew") : t("sync.open")}
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={syncing}
                    onClick={() => sync(key)}
                    className="shrink-0 gap-1.5 min-h-hit"
                  >
                    <RefreshCw className="size-4" strokeWidth={1.8} aria-hidden />
                    {t("sync.now")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="pt-1 text-body-sm text-muted-foreground">
        {brokers.length > 0 && <>{t("sync.others")} </>}
        <Link
          href={settingsHref}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            onOpen(settingsHref);
          }}
          className="font-medium text-foreground underline underline-offset-2"
        >
          {t("sync.connect")}
        </Link>
      </p>
    </section>
  );
}
