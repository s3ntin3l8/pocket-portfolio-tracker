"use client";

import {
  ChevronRight,
  CircleAlert,
  FileText,
  Link2,
  PencilLine,
  Plus,
  TriangleAlert,
  Unlink2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { BentoBox, ShareBar, ShareSwatch } from "@/components/holdings/bento-box";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import { Button } from "@/components/ui/button";
import { ScopeLink as Link } from "@/components/scope-link";
import { countryName } from "@/lib/country-name";
import {
  withOrigin,
  type AccountsModel,
  type AttentionItem,
  type DepotRow,
  type PersonGroup,
} from "@/lib/accounts/model";
import { cn, formatMoney, formatMoneyWhole, formatPercentPoints } from "@/lib/utils";
import { FsaBar, FsaLine } from "./fsa-bar";
import { MoveControls, ReorderList, ReorderRow, type ReorderApi } from "./accounts-reorder";
import { Monogram } from "./accounts-header";
import { formatSyncDate, holderTypeKey } from "./format";

type Origin = "settings" | null;

/** Opens one of the page's dialogs (`?sheet=`): add a person, add a depot (for a person), assign. */
export type OpenSheet = (
  sheet: "add-person" | "add-depot" | "assign",
  params?: { person?: string; depot?: string },
) => void;

/**
 * The strip under the header: one line per item, each with its own action. Gone when nothing
 * needs attention. The alert pattern: an outline, the alert icon, ink text (no red fill).
 */
export function AttentionStrip({
  items,
  origin,
  openSheet,
  className,
}: {
  items: readonly AttentionItem[];
  origin: Origin;
  openSheet: OpenSheet;
  className?: string;
}) {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  if (items.length === 0) return null;
  const eur = (v: string) => formatMoneyWhole(Number(v), "EUR", locale);
  return (
    <section
      aria-label={t("attentionTitle")}
      className={cn(
        "grid gap-x-6 rounded-box px-3.5 py-1 shadow-[inset_0_0_0_1px_var(--line-strong)] tab:px-[1.125rem] desk:grid-cols-2",
        className,
      )}
    >
      {items.map((item) => {
        let title: string;
        let detail: string;
        let action: React.ReactNode;
        if (item.kind === "broker") {
          const date = formatSyncDate(item.lastSyncAt, locale);
          const owner = item.holderName ?? t("noOwner");
          title = t(item.broker === "tr" ? "attentionTrTitle" : "attentionIbkrTitle");
          detail = date
            ? t("attentionBrokerDetail", { owner, date })
            : t("attentionBrokerDetailNoSync", { owner });
          action = (
            <Button asChild variant="default" size="sm">
              <Link href={withOrigin(`/accounts/depot/${item.portfolioId}#connection`, origin)}>
                {t("renew")}
              </Link>
            </Button>
          );
        } else if (item.kind === "fsa") {
          title = t("attentionFsaTitle", {
            name: item.holderName,
            over: eur(item.allocation.over),
          });
          detail = t("fsaAllocatedOf", {
            allocated: eur(item.allocation.allocated),
            cap: eur(item.allocation.cap),
          });
          action = (
            <Button asChild variant="outline" size="sm">
              <Link href={withOrigin(`/accounts/holder/${item.holderId}`, origin)}>{t("fix")}</Link>
            </Button>
          );
        } else {
          title = t("attentionUnassignedTitle", { name: item.portfolioName });
          detail = t("attentionUnassignedDetail");
          action = (
            <Button
              variant="outline"
              size="sm"
              onClick={() => openSheet("assign", { depot: item.portfolioId })}
            >
              {t("assign")}
            </Button>
          );
        }
        return (
          <div
            key={`${item.kind}:${"portfolioId" in item ? item.portfolioId : item.holderId}`}
            className="flex min-h-hit items-center gap-3 border-t border-line py-2.5 first:border-t-0 desk:[&:nth-child(2)]:border-t-0"
          >
            <TriangleAlert aria-hidden className="size-4 shrink-0 self-start mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-body-sm font-semibold">{title}</p>
              <p className="text-body-sm text-muted-foreground">{detail}</p>
            </div>
            <div className="shrink-0">{action}</div>
          </div>
        );
      })}
    </section>
  );
}

/** Message keys per state (a closed map, so every key is checked by the compiler). */
const STATE_LABEL = {
  connected: "state.connected",
  expired: "state.expired",
  awaiting: "state.awaiting",
  childUnsupported: "state.childUnsupported",
  importOnly: "state.importOnly",
  manualOnly: "state.manualOnly",
  mixed: "state.mixed",
  notConnected: "state.notConnected",
} as const;
const UPDATES_LABEL = {
  connected: "updates.connected",
  expired: "updates.expired",
  awaiting: "updates.awaiting",
  importOnly: "updates.importOnly",
  manualOnly: "updates.manualOnly",
  mixed: "updates.mixed",
  notConnected: "updates.notConnected",
} as const;

const STATE_ICON = {
  connected: Link2,
  expired: TriangleAlert,
  awaiting: CircleAlert,
  childUnsupported: FileText,
  importOnly: FileText,
  manualOnly: PencilLine,
  mixed: FileText,
  notConnected: Unlink2,
} as const;

function DepotRowLink({
  row,
  currency,
  origin,
}: {
  row: DepotRow;
  currency: string | null;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const p = row.portfolio;
  const country = p.country ? countryName(p.country, locale) : tDepot("noCountry");
  const flags = [
    p.cashCounted ? t("flagCash") : null,
    p.documentRetention ? t("flagDocs") : null,
  ].filter(Boolean);
  const Icon = STATE_ICON[row.state];
  const date = formatSyncDate(row.lastSyncAt, locale);
  const stateLine =
    row.state === "connected" && date
      ? t("syncedOn", { date })
      : row.state === "expired" && date
        ? t("lastSync", { date })
        : null;
  const href = withOrigin(
    `/accounts/depot/${p.id}${row.state === "expired" ? "#connection" : ""}`,
    origin,
  );
  return (
    <li className="border-t border-line first:border-t-0">
      <Link
        href={href}
        className="grid min-h-hit grid-cols-[2rem_minmax(0,1fr)_auto_1rem] items-center gap-x-3 gap-y-0.5 rounded-tile py-2.5 outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring desk:grid-cols-[2rem_minmax(0,1fr)_11rem_6rem_9.5rem_1rem]"
      >
        <span className="flex size-8 items-center justify-center">
          {p.brokerage ? (
            <BrokerageIcon brokerage={p.brokerage} decorative className="grayscale" />
          ) : (
            <span className="flex size-8 items-center justify-center rounded-tile text-micro font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]">
              {p.name.slice(0, 2).toUpperCase()}
            </span>
          )}
        </span>
        <span className="grid min-w-0">
          <span className="flex min-w-0 items-center gap-2">
            <DepotCode code={row.code} />
            {/* Phones: a long name wraps rather than losing its end to the value beside it. */}
            <span className="min-w-0 break-words font-medium desk:truncate">{p.name}</span>
          </span>
          <span className="text-body-sm text-muted-foreground desk:truncate">
            {[country, ...flags].join(" · ")}
          </span>
          {/* Phones: the state on its own line, only when it needs the user. */}
          {(row.state === "expired" || row.state === "awaiting") && (
            <span className="flex items-center gap-1.5 text-body-sm font-medium desk:hidden">
              <Icon aria-hidden className="size-3.5 shrink-0" />
              {t(STATE_LABEL[row.state])}
            </span>
          )}
        </span>
        <span className="hidden min-w-0 items-start gap-2 desk:flex">
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="grid min-w-0">
            <span
              className={cn(
                "truncate text-body-sm",
                row.state === "expired" || row.state === "awaiting"
                  ? "font-semibold"
                  : "text-muted-foreground",
              )}
            >
              {t(STATE_LABEL[row.state])}
            </span>
            {stateLine && (
              <span className="truncate text-body-sm text-muted-foreground">{stateLine}</span>
            )}
          </span>
        </span>
        <span className="hidden text-right text-body-sm desk:block">
          {row.fsaEligible && p.taxAllowanceAnnual != null ? (
            <>
              <span className="text-muted-foreground">{t("fsaShort")} </span>
              <span className="tabular">
                {formatMoneyWhole(Number(p.taxAllowanceAnnual), "EUR", locale)}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </span>
        <span className="tabular text-right font-semibold">
          {row.value === null || !currency ? "—" : formatMoney(Number(row.value), currency, locale)}
        </span>
        <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
      </Link>
    </li>
  );
}

function PersonBlock({
  person,
  currency,
  origin,
  openSheet,
  reorder,
  holderControls,
}: {
  person: PersonGroup;
  currency: string | null;
  origin: Origin;
  openSheet: OpenSheet;
  reorder: ReorderApi;
  /** Reorder mode: this holder's own Move up / Move down (and drag handle). */
  holderControls?: React.ReactNode;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const locale = useLocale();
  const h = person.holder;
  const type = tf(holderTypeKey(h.type));
  const meta =
    h.type === "child" && h.birthYear != null
      ? t("personMetaChild", { type, year: h.birthYear, count: person.depots.length })
      : t("personMeta", { type, count: person.depots.length });
  const depotIds = reorder.depotIds(h.id);
  const orderedDepots = depotIds
    .map((id) => person.depots.find((d) => d.portfolio.id === id))
    .filter((d): d is DepotRow => d !== undefined);
  return (
    <div
      className={cn(
        "grid gap-1",
        // In reorder mode the row wrapper is the first child, so it carries the divider instead.
        !reorder.active && "border-t border-line pt-3 first:border-t-0 first:pt-0",
      )}
    >
      <div className="grid gap-3 desk:grid-cols-[minmax(0,1fr)_auto_minmax(0,22rem)] desk:items-center">
        <div className="flex min-w-0 items-center gap-1">
          <Link
            href={withOrigin(`/accounts/holder/${h.id}`, origin)}
            className="flex min-h-hit min-w-0 flex-1 items-center gap-3 rounded-tile outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Monogram name={h.name} />
            <span className="grid min-w-0">
              <span className="truncate text-body font-medium">{h.name}</span>
              <span className="truncate text-body-sm text-muted-foreground">{meta}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
          {holderControls}
        </div>
        <div className="desk:text-right">
          <p className="tabular text-display font-light">
            {person.total === null || !currency
              ? "—"
              : formatMoney(Number(person.total), currency, locale)}
          </p>
          {person.share !== null && (
            <p className="text-body-sm text-muted-foreground">
              {t("shareOfHousehold", { share: formatPercentPoints(person.share * 100, locale, 0) })}
            </p>
          )}
        </div>
        {person.fsa && (
          <div className="grid min-w-0 gap-1.5">
            <p className="text-body-sm font-medium text-muted-foreground">{t("fsaLabel")}</p>
            <FsaLine allocation={person.fsa} />
            <FsaBar allocation={person.fsa} />
          </div>
        )}
      </div>
      {person.depots.length > 0 ? (
        reorder.active ? (
          <ReorderList ids={depotIds} onMove={(id, to) => reorder.moveDepot(h.id, id, to)}>
            <ul className="grid">
              {orderedDepots.map((row, i) => (
                <ReorderRow
                  key={row.portfolio.id}
                  id={row.portfolio.id}
                  as="li"
                  className="flex flex-col border-t border-line first:border-t-0 tab:flex-row tab:items-center tab:gap-1"
                >
                  {(handle) => (
                    <>
                      <ul className="min-w-0 tab:flex-1">
                        <DepotRowLink row={row} currency={currency} origin={origin} />
                      </ul>
                      <MoveControls
                        name={row.portfolio.name}
                        index={i}
                        total={orderedDepots.length}
                        onMove={(to) => reorder.moveDepot(h.id, row.portfolio.id, to)}
                        handle={handle}
                      />
                    </>
                  )}
                </ReorderRow>
              ))}
            </ul>
          </ReorderList>
        ) : (
          <ul className="grid">
            {orderedDepots.map((row) => (
              <DepotRowLink key={row.portfolio.id} row={row} currency={currency} origin={origin} />
            ))}
          </ul>
        )
      ) : (
        <p className="py-2 text-body-sm text-muted-foreground">{t("noDepots")}</p>
      )}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="normal-case tracking-normal font-medium text-muted-foreground"
          onClick={() => openSheet("add-depot", { person: h.id })}
        >
          <Plus aria-hidden />
          {t("addDepotFor", { name: h.name })}
        </Button>
      </div>
    </div>
  );
}

function NoOwnerBlock({
  rows,
  currency,
  origin,
  openSheet,
}: {
  rows: readonly DepotRow[];
  currency: string | null;
  origin: Origin;
  openSheet: OpenSheet;
}) {
  const t = useTranslations("Accounts");
  return (
    <div className="grid gap-1 border-t border-line pt-3">
      <h3 className="text-micro font-semibold uppercase tracking-label text-muted-foreground">
        {t("noOwnerTitle")}
      </h3>
      {rows.map((row) => (
        <div key={row.portfolio.id} className="flex items-center gap-2">
          <ul className="grid min-w-0 flex-1">
            <DepotRowLink row={row} currency={currency} origin={origin} />
          </ul>
          <Button
            variant="outline"
            size="sm"
            onClick={() => openSheet("assign", { depot: row.portfolio.id })}
          >
            {t("assign")}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The lead box: one group per person, then the quiet "No owner" line. */
export function PeopleBox({
  model,
  currency,
  origin,
  openSheet,
  reorder,
}: {
  model: AccountsModel;
  currency: string | null;
  origin: Origin;
  openSheet: OpenSheet;
  reorder: ReorderApi;
}) {
  const t = useTranslations("Accounts");
  const people = reorder.holderIds
    .map((id) => model.people.find((p) => p.holder.id === id))
    .filter((p): p is PersonGroup => p !== undefined);
  return (
    <section
      aria-labelledby="accounts-people"
      className="grid min-w-0 gap-4 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]"
    >
      <h2 id="accounts-people" className="text-heading font-medium">
        {t("peopleTitle")}
      </h2>
      <div className="grid gap-4">
        {reorder.active ? (
          <ReorderList ids={reorder.holderIds} onMove={reorder.moveHolder}>
            <div className="grid gap-4">
              {people.map((person, i) => (
                <ReorderRow
                  key={person.holder.id}
                  id={person.holder.id}
                  className="border-t border-line pt-3 first:border-t-0 first:pt-0"
                >
                  {(handle) => (
                    <PersonBlock
                      person={person}
                      currency={currency}
                      origin={origin}
                      openSheet={openSheet}
                      reorder={reorder}
                      holderControls={
                        <MoveControls
                          name={person.holder.name}
                          index={i}
                          total={people.length}
                          onMove={(to) => reorder.moveHolder(person.holder.id, to)}
                          handle={handle}
                        />
                      }
                    />
                  )}
                </ReorderRow>
              ))}
            </div>
          </ReorderList>
        ) : (
          people.map((person) => (
            <PersonBlock
              key={person.holder.id}
              person={person}
              currency={currency}
              origin={origin}
              openSheet={openSheet}
              reorder={reorder}
            />
          ))
        )}
        {model.unassigned.length > 0 && (
          <NoOwnerBlock
            rows={model.unassigned}
            currency={currency}
            origin={origin}
            openSheet={openSheet}
          />
        )}
      </div>
    </section>
  );
}

/** The side box: the split per person and how the depots update. No large figures. */
export function HouseholdBox({
  model,
  currency,
}: {
  model: AccountsModel;
  currency: string | null;
}) {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  const valued = model.people.filter((p) => p.total !== null && Number(p.total) > 0);
  const counts = (
    [
      "connected",
      "expired",
      "awaiting",
      "importOnly",
      "manualOnly",
      "mixed",
      "notConnected",
    ] as const
  ).filter((k) => model.updates[k] > 0);
  return (
    <BentoBox title={t("householdTitle")} tone="side">
      {valued.length > 0 && currency && (
        <div className="grid gap-2">
          <ShareBar segments={valued.map((p) => ({ key: p.holder.id, value: Number(p.total) }))} />
          <ul className="grid">
            {valued.map((p, i) => (
              <li
                key={p.holder.id}
                className="grid min-h-8 grid-cols-[auto_minmax(0,1fr)_auto_3rem] items-center gap-2 text-body-sm"
              >
                <ShareSwatch index={i} />
                <span className="truncate">{p.holder.name}</span>
                <span className="tabular">{formatMoney(Number(p.total), currency, locale)}</span>
                <span className="tabular text-right text-muted-foreground">
                  {p.share === null ? "—" : formatPercentPoints(p.share * 100, locale, 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {counts.length > 0 && (
        <div className="grid gap-1 border-t border-line pt-3">
          <h3 className="text-body-sm font-medium">{t("updatesTitle")}</h3>
          <dl className="grid">
            {counts.map((k) => (
              <div
                key={k}
                className="flex min-h-8 items-center justify-between gap-3 border-t border-line text-body-sm first:border-t-0"
              >
                <dt>{t(UPDATES_LABEL[k])}</dt>
                <dd className="tabular">{model.updates[k]}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </BentoBox>
  );
}
