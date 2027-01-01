"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  ExternalLink,
  MessageSquare,
  PenLine,
  Plus,
  Upload,
  UserRound,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAssistant } from "@/components/assistant/assistant-provider";
import type { AddTransactionInitial } from "@/components/add-transaction-form";
import { useApiClient } from "@/lib/api";
import { useMediaQuery } from "@/lib/use-media-query";
import { syncUrlParams } from "@/lib/url-state";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import { useOpenShellAdd, useRegisterShellAdd, useRegisterShellFlow } from "@/components/shell-add";
import {
  pickAssistantPortfolioId,
  pickDefaultPortfolioId,
  effectiveScopeValue,
  readSelectedScope,
  resolveScope,
  SCOPE_PARAM,
} from "@/lib/portfolio-selection";
import type { ImportTargetPortfolio } from "@/components/import-flow/types";
import {
  LazyImportFlowClient as ImportFlowClient,
  LazyNewEntryTabs as NewEntryTabs,
  LazyEventFlow as EventFlow,
  preloadAddMenuBodies,
} from "@/components/add-transaction-menu/lazy-bodies";
import { loadHarvestPrefill } from "@/components/add-transaction-menu/helpers";
import { AddMenuList, type AddMenuItem } from "@/components/add-flow/add-menu";
import { AddOverlay } from "@/components/add-flow/add-overlay";
import { ADD_PARAM, parseAddFlow, type AddFlow } from "@/components/add-flow/slots";
import { depotOptionsFor } from "@/components/transactions-table/row-parts";

/** What the one add dialog shows: the phone "+" sheet, or the overlay on one flow. */
type View = "menu" | AddFlow;

/** The shell's phone breakpoint (`tab:`): the anchored menu from here, the sheet below. */
const TAB_QUERY = "(min-width: 760px)";

/**
 * The "+" (STRUCTURE-add §A, A1). The shell instance (`autoOpenFromParams`, in the top bar)
 * owns everything: the anchored menu (from `tab:`), the phone sheet (the bottom bar's "+"),
 * the right-hand overlay with `?add=import|manual|event`, and every deep link into it.
 * Every other instance (the Add buttons on `/transactions` and `/holdings`) is a thin
 * trigger that opens the shell's menu, so one overlay reacts to the URL.
 */
export function AddTransactionMenu({
  autoOpenFromParams = false,
  isAdmin = false,
  hasPortfolios = true,
}: {
  autoOpenFromParams?: boolean;
  isAdmin?: boolean;
  /** `false`: the menu says "You need a depot first" and offers "New depot" instead of the
   *  three intents. The shell passes what its layout already loaded, so the menu never waits. */
  hasPortfolios?: boolean;
} = {}) {
  if (!autoOpenFromParams) return <AddTrigger />;
  return <AddFlowHost isAdmin={isAdmin} hasPortfolios={hasPortfolios} />;
}

/** A page's own Add button: opens the shell's menu, anchored to itself. */
function AddTrigger() {
  const tm = useTranslations("Manage");
  const openShellAdd = useOpenShellAdd();
  return (
    <Button
      aria-label={tm("addTransaction")}
      aria-haspopup="menu"
      onClick={(e) => openShellAdd(e.currentTarget)}
      onPointerEnter={preloadAddMenuBodies}
      onFocus={preloadAddMenuBodies}
    >
      <Plus className="size-4" />
      <span className="hidden sm:inline">{tm("addMenu.add")}</span>
    </Button>
  );
}

function AddFlowHost({ isAdmin, hasPortfolios }: { isAdmin: boolean; hasPortfolios: boolean }) {
  const tm = useTranslations("Manage");
  const t = useTranslations("AddFlow");
  const assistant = useAssistant();
  const api = useApiClient();
  const searchParams = useSearchParams();
  const isTab = useMediaQuery(TAB_QUERY);

  const [view, setView] = useState<View | null>(null);
  // The last view, still drawn while the dialog plays its exit animation.
  const [shown, setShown] = useState<View>("manual");
  if (view !== null && view !== shown) setShown(view);
  const [menuOpen, setMenuOpen] = useState(false);
  // Whether the open menu hangs off the top bar's "+" (its `aria-expanded`).
  const [menuOnPlus, setMenuOnPlus] = useState(false);
  const [portfolios, setPortfolios] = useState<ImportTargetPortfolio[] | null>(null);
  const [defaultPortfolioId, setDefaultPortfolioId] = useState("");
  // Whether that default came from the scope (the form shows its scope note); false only when
  // the harvest link pinned its own depot.
  const [initialPortfolioFromScope, setInitialPortfolioFromScope] = useState(true);
  const [initialTransaction, setInitialTransaction] = useState<AddTransactionInitial>();
  // Arrived through the share target (`?shared=1`): Import picks the shared files up.
  const [fromShare, setFromShare] = useState(false);
  // Import is reading files or reviewing drafts: Escape and an outside click do not close it.
  const [importBusy, setImportBusy] = useState(false);
  // Keep the last successful list available to async callers and for scope-based defaults.
  const fetchedRef = useRef<(ImportTargetPortfolio & { accountHolderId?: string | null })[]>([]);
  const portfolioRequest = useRef(0);
  const pendingMenuRefresh = useRef<Promise<ImportTargetPortfolio[] | null> | null>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  /** Bumped by every deep link; a harvest lookup still in flight opens only if it is the latest. */
  const deepLinkRequest = useRef(0);
  // What the menu anchors to: "+" in the top bar, or a page's own Add button.
  const anchorRef = useRef<HTMLElement | null>(null);
  // Where focus goes when the menu or the overlay closes: the "+" that opened it, or what had
  // focus when a shortcut or deep link opened the overlay.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // A hand-off to the assistant: its composer keeps focus, nothing returns it to "+".
  const handingOff = useRef(false);
  // Read in close-autofocus handlers, which run after an exit animation.
  const viewRef = useRef<View | null>(null);
  const menuVisible = useRef(false);
  useEffect(() => {
    viewRef.current = view;
    menuVisible.current = menuOpen || view === "menu";
  }, [view, menuOpen]);

  /** The selected portfolio (URL scope, else cookie scope), not blindly the first one. */
  const currentDefaultPortfolioId = useCallback(() => {
    return pickDefaultPortfolioId(
      fetchedRef.current,
      effectiveScopeValue(
        new URLSearchParams(window.location.search).get(SCOPE_PARAM),
        document.cookie,
      ),
    );
  }, []);

  const loadPortfolios = useCallback(async (): Promise<ImportTargetPortfolio[] | null> => {
    // Whichever open started most recently owns the list and the default.
    const request = ++portfolioRequest.current;
    pendingMenuRefresh.current = null;
    setDefaultPortfolioId(currentDefaultPortfolioId());
    setInitialPortfolioFromScope(true);
    try {
      const fetched = await api.listPortfolios();
      if (request !== portfolioRequest.current) return null;
      // Depot codes over the full list, so a depot keeps the code it has everywhere else.
      const mapped = depotOptionsFor(fetched);
      fetchedRef.current = mapped;
      setPortfolios(mapped);
      setDefaultPortfolioId(currentDefaultPortfolioId());
      setInitialPortfolioFromScope(true);
    } catch {
      // A failed refresh leaves the previous choices available.
    }
    return request === portfolioRequest.current ? fetchedRef.current : null;
  }, [api, currentDefaultPortfolioId]);

  function returnFocus() {
    const el = returnFocusRef.current;
    returnFocusRef.current = null;
    // A frame later: the bottom bar's "+" is hidden while the full-screen overlay is open and
    // shows again when it unmounts.
    if (el) requestAnimationFrame(() => el.isConnected && el.focus());
  }

  /** Open the overlay on `flow`. `returnFocus` defaults to whatever has focus now. */
  function openFlow(
    flow: AddFlow,
    opts: {
      returnFocus?: HTMLElement | null;
      prefill?: AddTransactionInitial;
      refresh?: boolean;
    } = {},
  ) {
    // No depot yet: every way in (`n`, `?add=`, `?entry=`, a harvest link) lands on the menu's
    // "You need a depot first", never on an empty form.
    if (!hasPortfolios) {
      openMenu();
      return;
    }
    returnFocusRef.current =
      opts.returnFocus !== undefined
        ? opts.returnFocus
        : (document.activeElement as HTMLElement | null);
    setInitialTransaction(opts.prefill);
    setMenuOpen(false);
    setView(flow);
    if (opts.refresh !== false) void loadPortfolios();
  }

  function openMenu(trigger?: HTMLElement | null) {
    const el = trigger ?? plusRef.current;
    preloadAddMenuBodies();
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (hasPortfolios) {
      const refresh = loadPortfolios();
      pendingMenuRefresh.current = refresh;
      void refresh.then(() => {
        if (pendingMenuRefresh.current === refresh) pendingMenuRefresh.current = null;
      });
    }
    returnFocusRef.current = el;
    // From `tab:` the menu hangs off its trigger; below it (the bottom bar's "+", a page's Add
    // button on a phone) it is the sheet that rises from the bottom bar.
    if (isTab && el) {
      anchorRef.current = el;
      setMenuOnPlus(el === plusRef.current);
      setMenuOpen(true);
    } else {
      setView("menu");
    }
  }

  // The bottom bar's "+" and the pages' Add buttons reach this instance.
  useRegisterShellAdd(openMenu, true);
  // The assistant's draft card ("Edit by hand") opens a flow from outside the overlay. The
  // draft id is written a frame later, after the dialog's history marker, like `?add=`.
  useRegisterShellFlow((flow, options) => {
    openFlow(flow);
    const draft = options?.draft;
    if (draft) requestAnimationFrame(() => syncUrlParams({ draft }));
  });

  const close = useCallback(() => {
    // `draft` (the assistant's draft in By hand) belongs to the open flow: it goes with it.
    syncUrlParams({ [ADD_PARAM]: null, draft: null });
    setFromShare(false);
    setMenuOpen(false);
    setView(null);
  }, []);

  /** Pills and `useAddShell().switchFlow`: another flow in the same overlay. */
  const switchFlow = useCallback(
    (flow: AddFlow) => {
      syncUrlParams({ draft: null });
      setInitialTransaction(undefined);
      setView(flow);
      void loadPortfolios();
    },
    [loadPortfolios],
  );

  // `?add=` follows the open flow. Written after the dialog's back-to-close marker is pushed
  // (child effects run first), so the marker's entry carries it and the entry below stays
  // clean: closing returns there without `?add=`. Removed in `close`.
  useEffect(() => {
    if (view && view !== "menu") syncUrlParams({ [ADD_PARAM]: view });
  }, [view]);

  // Forward onto an entry an overlay used to own (Back closed it): the URL still says `?add=`
  // with nothing open. Drop it rather than reopen, which would push another history entry.
  useEffect(() => {
    const onPop = () => {
      if (
        viewRef.current === null &&
        parseAddFlow(new URL(window.location.href).searchParams.get(ADD_PARAM))
      )
        syncUrlParams({ [ADD_PARAM]: null });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Arrival with `?add=` (a reload, a link): strip it from this entry and open the flow,
  // which writes it again onto the marker's entry. The share target (`?shared=1`) and the
  // "Import" shortcut (`?import=1`) open Import.
  useEffect(() => {
    const flow = parseAddFlow(searchParams.get(ADD_PARAM));
    const shared = searchParams.get("shared") === "1";
    const importFlag = searchParams.get("import") === "1";
    // Both one-shot flags leave this entry (the one closing returns to), so neither a reload
    // nor Back replays them; Import gets the share as a prop.
    syncUrlParams({ [ADD_PARAM]: null, import: null, shared: null });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opening from the URL on arrival
    setFromShare(shared);
    if (shared || importFlag) openFlow("import", { returnFocus: null });
    else if (flow) openFlow(flow, { returnFocus: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep links onto a flow: the tax page's "Harvest" (`?harvestInstrument=<id>`, a Sell
  // prefilled for that instrument), the command bar and `n` (`?entry=transaction|import`),
  // and the retired full pages' redirects (`?entry=corporate-action|merger`). Reactive to the
  // params (a same-page navigation re-renders this mounted component); the one-shot params are
  // dropped before the overlay opens, so the rest of the view state (`?scope=`…) survives and
  // the dialog's history marker is pushed on a clean entry.
  const harvestInstrumentParam = searchParams.get("harvestInstrument");
  const harvestDepotParam = searchParams.get("harvestDepot");
  const entryParam = searchParams.get("entry");
  useEffect(() => {
    if (!harvestInstrumentParam && !entryParam) return;
    syncUrlParams({ entry: null, harvestInstrument: null, harvestDepot: null });
    if (!harvestInstrumentParam) {
      deepLinkRequest.current++;
      const flow: AddFlow =
        entryParam === "import"
          ? "import"
          : entryParam === "corporate-action" || entryParam === "merger"
            ? "event"
            : "manual";
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a deep link opens the overlay
      openFlow(flow);
      return;
    }
    // Stripping the params above re-renders with them gone, which re-runs this effect, so the
    // lookup is not cancelled from the cleanup: only a newer deep link supersedes it.
    const request = ++deepLinkRequest.current;
    const returnTo = document.activeElement as HTMLElement | null;
    void (async () => {
      const loading = loadPortfolios();
      const refresh = portfolioRequest.current;
      const list = await loading;
      if (list === null || request !== deepLinkRequest.current) return;
      // The harvest row names its own depot; accept it only when it is one of the user's
      // portfolios, otherwise fall back to the scope's default depot (so its scope note stays).
      const pinnedDepotId =
        harvestDepotParam && list.some((p) => p.id === harvestDepotParam)
          ? harvestDepotParam
          : null;
      const resolveDepotId = () => pinnedDepotId ?? currentDefaultPortfolioId();
      const depotId = resolveDepotId();
      const prefill = await loadHarvestPrefill(api, harvestInstrumentParam, depotId);
      // The lot quantity belongs to this depot and this opening.
      if (
        request !== deepLinkRequest.current ||
        refresh !== portfolioRequest.current ||
        depotId !== resolveDepotId()
      )
        return;
      setDefaultPortfolioId(depotId);
      setInitialPortfolioFromScope(pinnedDepotId === null);
      openFlow("manual", { returnFocus: returnTo, prefill: prefill ?? undefined, refresh: false });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [harvestInstrumentParam, harvestDepotParam, entryParam]);

  /** Close everything and open the assistant's dock in add mode, leaving the composer untouched. */
  function handOffToAssistant(portfolio?: { id: string; name?: string }) {
    handingOff.current = true;
    close();
    // After the close has committed, so the assistant (not this dialog) ends up focused.
    requestAnimationFrame(() =>
      assistant.open({
        ...(portfolio ? { scope: `p:${portfolio.id}` } : {}),
        // The dock opens on "Describe a transaction" rather than the general suggestions.
        intent: "add",
      }),
    );
  }

  function loadPortfoliosFromMenu() {
    // A row chosen while this menu's refresh is pending can use the same request.
    const pending = pendingMenuRefresh.current;
    pendingMenuRefresh.current = null;
    return pending ?? loadPortfolios();
  }

  async function describeToAssistant() {
    const list = await loadPortfoliosFromMenu();
    if (list === null || !menuVisible.current) return;
    const scope = resolveScope({
      param: new URLSearchParams(window.location.search).get(SCOPE_PARAM),
      cookie: readSelectedScope(document.cookie),
    });
    const targetId = pickAssistantPortfolioId(fetchedRef.current, scope);
    const target = targetId ? list.find((p) => p.id === targetId) : undefined;
    handOffToAssistant(target);
  }

  /** A menu row chose a flow: the phone sheet turns into the overlay (one dialog, one history
   *  marker); the anchored menu closes and the overlay opens, returning focus to its anchor. */
  function choose(flow: AddFlow) {
    if (view === "menu") {
      setView(flow);
    } else openFlow(flow, { returnFocus: anchorRef.current, refresh: false });
    void loadPortfoliosFromMenu();
  }

  /** A link row: the sheet closes into a navigation, so its marker is not popped (which would
   *  cancel the navigation). */
  /**
   * A link row. Already on Accounts, a navigation would push a second entry for the same page
   * and Accounts would not react to it: close the menu and open the depot sheet there
   * through its `?sheet=` instead, so the history grows only by the sheet's own entry. The
   * phone sheet's close goes Back first; the param is written once that lands.
   */
  function onNavigate(event: React.MouseEvent) {
    if (/\/accounts\/?$/.test(window.location.pathname)) {
      event.preventDefault();
      let written = false;
      const write = () => {
        if (written) return;
        written = true;
        window.removeEventListener("popstate", write);
        syncUrlParams({ sheet: "add-depot" });
      };
      if (view === "menu") {
        window.addEventListener("popstate", write);
        setTimeout(write, 400);
      } else write();
      close();
      return;
    }
    if (view === "menu") suppressNextHistoryBack();
    setMenuOpen(false);
    setView(null);
  }

  const items: AddMenuItem[] = hasPortfolios
    ? [
        {
          id: "import",
          icon: Upload,
          label: t("menu.import"),
          hint: t("menu.importHint"),
          shortcut: "I",
          onSelect: () => choose("import"),
        },
        {
          id: "manual",
          icon: PenLine,
          label: t("menu.manual"),
          hint: t("menu.manualHint"),
          shortcut: "A",
          onSelect: () => choose("manual"),
        },
        ...(assistant.available
          ? [
              {
                id: "assistant",
                icon: MessageSquare,
                label: t("menu.assistant"),
                hint: t("menu.assistantHint"),
                shortcut: "D",
                onSelect: () => void describeToAssistant(),
              },
            ]
          : []),
        {
          id: "event",
          icon: ArrowLeftRight,
          label: t("menu.event"),
          hint: t("menu.eventHint"),
          quiet: true,
          onSelect: () => choose("event"),
        },
        {
          id: "accounts",
          icon: UserRound,
          label: t("menu.accounts"),
          hint: t("menu.accountsHint"),
          quiet: true,
          trailing: ExternalLink,
          href: "/accounts",
          // On Accounts already: the depot sheet, which can also name a new person.
          onSelect: onNavigate,
        },
      ]
    : [
        {
          id: "new-depot",
          icon: Plus,
          label: t("menu.newDepot"),
          href: "/accounts?sheet=add-depot",
          onSelect: onNavigate,
        },
      ];
  const intro = hasPortfolios ? undefined : (
    <p className="px-3 pb-1 pt-2 text-body-sm text-muted-foreground">{t("menu.noDepot")}</p>
  );

  /** Close-autofocus of the menu, the sheet and the overlay: focus goes back to "+" only
   *  when nothing else is open (the sheet turning into the overlay is not a close). */
  function onCloseAutoFocus(e: Event) {
    e.preventDefault();
    if (viewRef.current !== null) return;
    if (handingOff.current) {
      handingOff.current = false;
      return;
    }
    returnFocus();
  }

  const loading = (
    <div className="flex justify-center py-10" role="status" aria-live="polite">
      <Spinner size="md" className="text-muted-foreground" />
    </div>
  );
  const body =
    shown === "menu" ? null : !portfolios ? (
      loading
    ) : shown === "import" ? (
      <ImportFlowClient
        portfolios={portfolios}
        defaultPortfolioId={defaultPortfolioId}
        onClose={close}
        shared={fromShare}
        onBusyChange={setImportBusy}
      />
    ) : shown === "event" ? (
      <EventFlow
        portfolios={portfolios}
        defaultPortfolioId={defaultPortfolioId}
        isAdmin={isAdmin}
      />
    ) : (
      <NewEntryTabs
        // A new body per flow, so the event form never inherits the transaction form's state.
        key={shown}
        portfolios={portfolios}
        initialPortfolioId={defaultPortfolioId}
        initialPortfolioFromScope={initialPortfolioFromScope}
        value={shown === "manual" ? "transaction" : "corporate-action"}
        onValueChange={() => {}}
        initialTransaction={shown === "manual" ? initialTransaction : undefined}
        stickyFooter
        isAdmin={isAdmin}
        hideTabList
        visibleTabs={[shown === "manual" ? "transaction" : "corporate-action"]}
        onAssistantHandOff={shown === "manual" ? handOffToAssistant : undefined}
      />
    );

  return (
    <>
      {/* The shell's add: a round plus in the top bar from `tab:`; on phones the bottom bar's
          centre button opens the sheet (`useRegisterShellAdd`). */}
      <Popover
        open={menuOpen}
        onOpenChange={(open) => {
          if (!open) setMenuOpen(false);
        }}
      >
        <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
        <Button
          ref={plusRef}
          size="icon"
          aria-label={tm("addTransaction")}
          aria-haspopup="menu"
          aria-expanded={menuOpen && menuOnPlus}
          onClick={(e) => openMenu(e.currentTarget)}
          onPointerEnter={preloadAddMenuBodies}
          onFocus={preloadAddMenuBodies}
          className="hidden tab:inline-flex [&_svg]:size-5"
        >
          <Plus />
        </Button>
        <PopoverContent
          // The menu inside is the widget, so no dialog around it (Radix's default). The popover
          // portals to <body>, so it is its own named landmark.
          role="region"
          aria-label={t("menu.label")}
          align="end"
          className="w-[23rem] max-w-[calc(100vw-1.5rem)] rounded-box p-1.5"
          // A click on the anchor toggles the menu itself; letting the outside-press close it
          // first would reopen it on the same click.
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <AddMenuList label={t("menu.label")} items={items} intro={intro} />
        </PopoverContent>
      </Popover>

      <Dialog
        open={view !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        {shown === "menu" ? (
          <DialogContent
            placement="sheet"
            hideClose
            aria-describedby={undefined}
            onCloseAutoFocus={onCloseAutoFocus}
            className="block gap-0 p-0"
          >
            <DialogTitle className="sr-only">{t("menu.label")}</DialogTitle>
            <span
              aria-hidden
              className="mx-auto mb-2 mt-2.5 block h-1 w-10 rounded-pill bg-border"
            />
            <AddMenuList
              label={t("menu.label")}
              items={items}
              intro={intro}
              className="px-2 pb-[max(0.6rem,env(safe-area-inset-bottom))]"
            />
          </DialogContent>
        ) : (
          <AddOverlay
            flow={shown}
            onFlowChange={switchFlow}
            onClose={close}
            // An import in progress (files being read, drafts in review) survives a stray
            // Escape or outside click; an empty or finished queue closes like the others.
            dismissible={shown !== "import" || !importBusy}
            onCloseAutoFocus={onCloseAutoFocus}
          >
            {body}
          </AddOverlay>
        )}
      </Dialog>
    </>
  );
}
