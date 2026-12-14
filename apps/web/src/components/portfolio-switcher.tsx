"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import Decimal from "decimal.js";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronDown, ChevronRight, Layers, Users, X } from "lucide-react";
import type { Portfolio, AccountHolder, NetWorth } from "@portfolio/api-client";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import { codedPickerLabel } from "@/components/portfolio-picker";
import { BACK_BUTTON_CLASS } from "@/components/back-button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { ScopeLink } from "@/components/scope-link";
import { useSearchParams } from "next/navigation";
import { useApiClient } from "@/lib/api";
import { noDisplayFigures } from "@/lib/fx-missing";
import { parseDecimal } from "@/lib/holdings-map/decimal";
import { depotCode, type DepotCodePortfolio } from "@/lib/holdings-map/depot-code";
import { cn, formatNetWorth } from "@/lib/utils";
import {
  SELECTED_PORTFOLIO_COOKIE,
  SCOPE_PARAM,
  formatScopeParam,
  qualifyingHolders,
  parseScopeParam,
  scopeToCookieValue,
  type ScopeSelection,
} from "@/lib/portfolio-selection";

/** Params that belong to the previous scope's view and must not survive a scope change:
 *  the Holdings drill-in override and list pagination. */
export const SCOPE_RESET_PARAMS = ["portfolio", "page"];

const ONE_YEAR = 60 * 60 * 24 * 365;

/** The `pf` cookie: the default scope for scope-less URLs. */
function writeScopeCookie(scope: ScopeSelection) {
  document.cookie = `${SELECTED_PORTFOLIO_COOKIE}=${scopeToCookieValue(scope)}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}

// The scope picker in the top bar: a 44px pill outlined in `line-strong` (DESIGN.md Switches
// and pickers). It is the bar's one flexible item: capped by the bar's width (container
// queries on its row) and truncating its label, so the bar never wraps.
const SCOPE_PILL =
  "inline-flex min-h-hit min-w-0 max-w-full items-center gap-2 rounded-pill py-1 pl-2.5 pr-3.5 text-body-sm font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] tab:max-w-[12rem] @min-[72rem]:max-w-[16rem] @min-[90.75rem]:max-w-[20rem]";

/** Width of the desktop popover (it is clamped into the viewport). */
const POPOVER_WIDTH = 352;

type SwitcherPortfolio = Pick<Portfolio, "id" | "name" | "brokerage" | "accountHolder"> & {
  accountHolderId?: string | null;
  country?: string | null;
};

/** Pages that ignore the scope: a pick there goes to Holdings in that scope. */
const SCOPELESS = ["/accounts"];

/**
 * Global scope selector in the app shell header: All portfolios, each person with their depots
 * indented under them, the depots without a person, and "Manage people and depots" (Accounts).
 * A person is a scope of their own (`h:<id>`) only with two depots or more; with one, their row
 * is a heading and the depot is the choice.
 *
 * One overlay tree for every width (a breakpoint must never swap it): a Radix dialog that is a
 * full-width sheet dropping from the top over a scrim on phones (rows in the body size), and a
 * popover anchored under the button, without a scrim, from 760px.
 *
 * The URL is the source of truth: selecting an item pushes `?scope=` (a history entry, so
 * back/forward restores the previous scope) and also writes the `pf` cookie, which remains the
 * default for scope-less URLs. Other search params are preserved.
 * - Portfolio: `?scope=p:<portfolioId>` / `pf=<portfolioId>`
 * - Holder aggregate: `?scope=h:<holderId>` / `pf=holder:<holderId>`
 * - All: `?scope=all` / `pf=all`
 */
export function PortfolioSwitcher({
  portfolios,
  holders = [],
  selectedId,
  selectedHolderId = null,
}: {
  portfolios: SwitcherPortfolio[];
  /** The people (account holders). Only those with depots are listed. */
  holders?: Pick<AccountHolder, "id" | "name">[];
  selectedId: string | null;
  selectedHolderId?: string | null;
}) {
  const t = useTranslations("PortfolioSwitcher");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const [anchor, setAnchor] = React.useState<{ top: number; left: number } | null>(null);
  const [valuation, setValuation] = React.useState<{
    loaded: boolean;
    data: NetWorth | null;
  }>({ loaded: false, data: null });
  const fetchStartedRef = React.useRef(false);
  const loadedOkRef = React.useRef(false);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (!open) {
      if (!loadedOkRef.current) fetchStartedRef.current = false;
      return;
    }
    if (fetchStartedRef.current) return;
    fetchStartedRef.current = true;
    api
      .getNetWorth()
      .then((data) => {
        loadedOkRef.current = true;
        if (mountedRef.current) setValuation({ loaded: true, data });
      })
      .catch(() => {
        if (mountedRef.current) setValuation({ loaded: true, data: null });
      });
  }, [open, api]);

  const scopeHolders = qualifyingHolders(portfolios, holders);
  const scopeable = new Set(scopeHolders.map((h) => h.id));

  // A scope in the URL wins over the server-provided selection (the layout isn't
  // re-rendered by a search-param navigation, so its props can lag the URL).
  const urlScope = parseScopeParam(searchParams.get(SCOPE_PARAM));
  let scopedId = selectedId;
  let scopedHolderId = selectedHolderId;
  if (urlScope) {
    scopedId =
      urlScope.kind === "portfolio" && portfolios.some((p) => p.id === urlScope.portfolioId)
        ? urlScope.portfolioId
        : null;
    scopedHolderId =
      urlScope.kind === "holder" && scopeHolders.some((h) => h.id === urlScope.holderId)
        ? urlScope.holderId
        : null;
  }

  // When the user drills into a portfolio from /portfolios (card click), we land on
  // /holdings?portfolio=<id> without touching the scope. Reflect that transient
  // override in the switcher so the label is accurate. Precedence: the drill-in override
  // beats `?scope=` for the label because it is what the positions table shows; the other
  // cards on that page still follow the scope. Picking anything here drops the override.
  const overrideParam = pathname === "/holdings" ? searchParams.get("portfolio") : null;
  const overrideActive = !!overrideParam && portfolios.some((p) => p.id === overrideParam);
  const effectiveSelectedId = overrideActive ? overrideParam : scopedId;
  const effectiveHolderId = overrideActive ? null : scopedHolderId;

  // The desktop popover sits under the button; measured when it opens and on resize.
  const place = React.useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 16);
    setAnchor({
      top: Math.round(rect.bottom + 8),
      left: Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))),
    });
  }, []);
  React.useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, place]);

  if (portfolios.length === 0) return null;

  function onSelect(scope: ScopeSelection) {
    setOpen(false);
    writeScopeCookie(scope);
    const scopeless = SCOPELESS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    const params = new URLSearchParams(scopeless ? "" : searchParams.toString());
    for (const key of SCOPE_RESET_PARAMS) params.delete(key);
    params.set(SCOPE_PARAM, formatScopeParam(scope));
    // push (not replace): a scope change is a navigation the back button should undo.
    // `ScopeSync` (in the app shell) refreshes the layout for the new scope — for this
    // push and for back/forward alike.
    router.push(`${scopeless ? "/holdings" : pathname}?${params.toString()}`);
  }

  const selectedPortfolio = portfolios.find((p) => p.id === effectiveSelectedId);
  const selectedHolder = scopeHolders.find((h) => h.id === effectiveHolderId);

  const portfolioLabel = (p: Pick<Portfolio, "name" | "brokerage" | "accountHolder">) => {
    const parts = [p.name];
    if (p.brokerage) parts.push(p.brokerage);
    if (p.accountHolder) parts.push(p.accountHolder);
    return parts.join(" · ");
  };

  // With a single portfolio and no person to scope to there's nothing to switch between,
  // but a static label still tells the user which portfolio every screen is scoped to (the
  // scope is otherwise invisible). Purely an indicator.
  if (portfolios.length === 1 && scopeHolders.length === 0) {
    const only = portfolios[0]!;
    return (
      <div className={SCOPE_PILL} title={portfolioLabel(only)}>
        <BrokerageIcon brokerage={only.brokerage} className="size-6 shrink-0 rounded-xs" />
        <span className="min-w-0 truncate">
          <span className="sr-only">{t("label")}:</span> {portfolioLabel(only)}
        </span>
      </div>
    );
  }

  // The generic All / holder icons give way on phones so the label gets the room; a broker
  // logo stays, since it is what tells two same-named portfolios apart.
  const triggerIcon = selectedHolder ? (
    <Users className="size-4 shrink-0 text-muted-foreground max-tab:hidden" />
  ) : selectedPortfolio ? (
    // The label already names the broker; the logo's own name would only repeat it.
    <BrokerageIcon
      brokerage={selectedPortfolio.brokerage}
      className="size-6 shrink-0 rounded-xs"
      decorative
    />
  ) : (
    <Layers className="size-4 shrink-0 text-muted-foreground max-tab:hidden" />
  );
  const triggerLabel = selectedHolder
    ? selectedHolder.name
    : selectedPortfolio
      ? portfolioLabel(selectedPortfolio)
      : t("all");

  // People with depots, each followed by their depots; then the depots without a person.
  const known = new Set(holders.map((h) => h.id));
  const groups = holders
    .map((h) => ({ holder: h, depots: portfolios.filter((p) => p.accountHolderId === h.id) }))
    .filter((g) => g.depots.length > 0);
  const loose = portfolios.filter((p) => !p.accountHolderId || !known.has(p.accountHolderId));
  const allSelected = !effectiveSelectedId && !effectiveHolderId;

  const codedPortfolios: DepotCodePortfolio[] = portfolios.map((p) => ({
    id: p.id,
    accountHolderId: p.accountHolderId ?? null,
    country: p.country ?? null,
  }));
  const codeFor = (p: SwitcherPortfolio) =>
    depotCode(
      { id: p.id, accountHolderId: p.accountHolderId ?? null, country: p.country ?? null },
      codedPortfolios,
    );

  const displayCurrency = valuation.data?.displayCurrency ?? null;
  const depotValues = new Map(
    (valuation.data?.byPortfolio ?? []).flatMap((d) => {
      const holdings = d.holdings ?? [];
      const blind =
        holdings.length > 0 &&
        holdings.every(noDisplayFigures) &&
        (parseDecimal(d.netWorth)?.isZero() ?? false);
      return blind ? [] : [[d.portfolioId, d.netWorth] as const];
    }),
  );
  const householdTotal = valuation.data?.netWorth ?? null;
  const holderTotal = (depots: SwitcherPortfolio[]): string | null => {
    const valued = depots
      .map((d) => depotValues.get(d.id))
      .filter((v): v is string => v !== undefined);
    if (valued.length === 0) return null;
    return valued
      .reduce((sum, v) => {
        try {
          return sum.plus(new Decimal(v));
        } catch {
          return sum;
        }
      }, new Decimal(0))
      .toString();
  };
  const valueLabel = (value: string | null) => {
    if (!valuation.loaded) return null;
    const text =
      value === null || !displayCurrency ? "—" : formatNetWorth(value, displayCurrency, locale);
    return (
      <span className="shrink-0 text-right text-body-sm font-normal text-muted-foreground tabular">
        {text}
      </span>
    );
  };

  const row =
    "flex min-h-hit w-full min-w-0 cursor-pointer items-center gap-3 rounded-tile px-3 text-left text-body-sm transition-colors max-tab:text-body hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring";
  const tick = (on: boolean) => (
    <Check aria-hidden className={cn("size-4 shrink-0", on ? "visible" : "invisible")} />
  );
  const depotButton = (p: SwitcherPortfolio, indent: boolean) => (
    <li key={p.id}>
      <button
        type="button"
        aria-current={p.id === effectiveSelectedId ? "true" : undefined}
        onClick={() => onSelect({ kind: "portfolio", portfolioId: p.id })}
        className={cn(row, indent && "pl-8")}
      >
        {p.brokerage ? (
          <BrokerageIcon brokerage={p.brokerage} decorative className="size-6 shrink-0" />
        ) : (
          <span aria-hidden className="size-6 shrink-0" />
        )}
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <DepotCode code={codeFor(p)} size="sm" className="shrink-0" />
          <span className="min-w-0 truncate">
            {codedPickerLabel(p, locale, tDepot("noCountry"))}
          </span>
        </span>
        {valueLabel(depotValues.get(p.id) ?? null)}
        {tick(p.id === effectiveSelectedId)}
      </button>
    </li>
  );

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (next) place();
        setOpen(next);
      }}
    >
      {/* Named by its content, not an aria-label: the name must contain the visible scope
          (WCAG 2.5.3, axe label-content-name-mismatch), so "Portfolio" is a hidden prefix. */}
      <DialogPrimitive.Trigger
        ref={triggerRef}
        className={cn(
          SCOPE_PILL,
          "cursor-pointer transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {triggerIcon}
        <span className="min-w-0 truncate">
          <span className="sr-only">{t("label")}:</span> {triggerLabel}
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-text-2" aria-hidden />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out tab:bg-transparent" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-testid="scope-switcher"
          style={
            anchor
              ? ({
                  "--sw-top": `${anchor.top}px`,
                  "--sw-left": `${anchor.left}px`,
                } as React.CSSProperties)
              : undefined
          }
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-popover text-popover-foreground shadow-modal outline-none",
            // Phones: a full-width sheet from the top edge.
            "max-tab:inset-x-0 max-tab:top-0 max-tab:max-h-[85dvh] max-tab:rounded-b-box max-tab:pt-[env(safe-area-inset-top)] max-tab:data-[state=open]:animate-page-in max-tab:data-[state=closed]:animate-page-out",
            // From 760px: a popover under the button.
            "tab:top-(--sw-top) tab:left-(--sw-left) tab:w-[min(22rem,calc(100vw-1rem))] tab:max-h-[calc(100dvh-var(--sw-top,4rem)-1rem)] tab:rounded-box tab:data-[state=open]:animate-pop-in tab:data-[state=closed]:animate-pop-out",
          )}
        >
          <div className="flex min-h-14 items-center gap-3 px-4 tab:sr-only">
            <DialogPrimitive.Title className="flex-1 text-body font-medium">
              {t("show")}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label={t("close")} className={BACK_BUTTON_CLASS}>
              <X aria-hidden className="size-[18px]" />
            </DialogPrimitive.Close>
          </div>
          <nav aria-label={t("show")} className="min-h-0 flex-1 overflow-y-auto p-2">
            <ul className="grid grid-cols-1 gap-0.5">
              <li>
                <button
                  type="button"
                  aria-current={allSelected ? "true" : undefined}
                  onClick={() => onSelect({ kind: "all" })}
                  className={row}
                >
                  <Layers aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{t("all")}</span>
                  {valueLabel(householdTotal)}
                  {tick(allSelected)}
                </button>
              </li>
              {groups.map(({ holder, depots }) => (
                <li key={holder.id} className="mt-1 border-t border-line pt-1">
                  {scopeable.has(holder.id) ? (
                    <button
                      type="button"
                      aria-current={holder.id === effectiveHolderId ? "true" : undefined}
                      onClick={() => onSelect({ kind: "holder", holderId: holder.id })}
                      className={row}
                    >
                      <Users aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate font-medium">{holder.name}</span>
                      {valueLabel(holderTotal(depots))}
                      {tick(holder.id === effectiveHolderId)}
                    </button>
                  ) : (
                    <p className="flex min-h-10 items-center gap-3 px-3 text-body-sm font-medium text-muted-foreground max-tab:min-h-hit max-tab:text-body">
                      <Users aria-hidden className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{holder.name}</span>
                      {valueLabel(holderTotal(depots))}
                      <span aria-hidden className="size-4 shrink-0" />
                    </p>
                  )}
                  <ul className="grid grid-cols-1 gap-0.5">
                    {depots.map((p) => depotButton(p, true))}
                  </ul>
                </li>
              ))}
              {loose.length > 0 && (
                <li className="mt-1 border-t border-line pt-1">
                  {groups.length > 0 && (
                    <p className="flex min-h-10 items-center px-3 text-micro font-semibold uppercase tracking-label text-muted-foreground">
                      {t("noOwner")}
                    </p>
                  )}
                  <ul className="grid grid-cols-1 gap-0.5">
                    {loose.map((p) => depotButton(p, groups.length > 0))}
                  </ul>
                </li>
              )}
            </ul>
          </nav>
          <div className="border-t border-line p-2">
            <ScopeLink
              href="/accounts"
              onClick={() => setOpen(false)}
              className={cn(row, "font-medium")}
            >
              <span className="min-w-0 flex-1 truncate">{t("manage")}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </ScopeLink>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
