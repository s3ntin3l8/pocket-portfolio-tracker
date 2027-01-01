"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import { AddTransaction } from "@/components/add-transaction";
import type { AddTransactionInitial, DepotOption } from "@/components/add-transaction-form";
import { RecordCorporateAction } from "@/components/record-corporate-action";

export type NewEntryTab = "transaction" | "corporate-action";

/**
 * Unifies the manual-entry forms behind one tabbed page. A transaction is
 * portfolio-scoped; a corporate action (split, bonus, rights, or merger) is either
 * instrument-global or portfolio-scoped depending on the type — handled within a
 * single form component.
 *
 * The portfolio picker makes the destination explicit. Shared by the transaction
 * tab, absent from the corporate-action tab when the type is not a merger.
 */
const ALL_TABS: NewEntryTab[] = ["transaction", "corporate-action"];

export function NewEntryTabs({
  portfolios,
  initialPortfolioId,
  initialPortfolioFromScope = true,
  initialTransaction,
  stickyFooter = false,
  isAdmin = false,
  value,
  onValueChange,
  hideTabList = false,
  visibleTabs = ALL_TABS,
  onAssistantHandOff,
}: {
  /** The depots (the add dialog attaches each one's depot code). */
  portfolios: (PickablePortfolio & Pick<DepotOption, "depotCode">)[];
  initialPortfolioId: string;
  /** Whether `initialPortfolioId` is the scope's depot; false when a caller pins another
   *  depot (a harvest prefill names its own), so the form does not claim it came from the scope. */
  initialPortfolioFromScope?: boolean;
  /** Prefill for the Transaction tab (e.g. a harvest-suggestion sell draft from
   *  `/tax`, threaded in via `?harvestInstrument=<id>`). */
  initialTransaction?: AddTransactionInitial;
  /** Pin each tab's submit button in a sticky footer (#472) — the sheet caller
   *  (`add-transaction-menu.tsx`) turns this on; the full `/transactions/new` page leaves
   *  it off (a bottom-pinned bar there would sit under the fixed bottom-nav). */
  stickyFooter?: boolean;
  isAdmin?: boolean;
  /** Controlled active tab — the caller owns the state, so changing it on an already-
   *  mounted tree (deep-link prefill, manual reset, …) takes effect without remount. */
  value: NewEntryTab;
  onValueChange: (tab: NewEntryTab) => void;
  /** Suppress the in-body segmented tab control — the desktop rail's "Instrument event"
   *  destination hosts corporate-action as a standalone form instead. */
  hideTabList?: boolean;
  /** Restrict which tabs are mounted — e.g. the desktop rail's "Add transaction" destination
   *  only ever shows the transaction tab. Defaults to both tabs. */
  visibleTabs?: NewEntryTab[];
  /** Offer "Describe it to the assistant" on the transaction tab (when the assistant is
   *  configured). The caller closes this overlay and opens the assistant for the portfolio. */
  onAssistantHandOff?: (portfolio: { id: string; name: string }) => void;
}) {
  const tt = useTranslations("Manage.tx");
  const tca = useTranslations("CorpAction");
  const tb = useTranslations("ByHand");
  const { available: assistantAvailable } = useAssistant();
  const [selectedDepot, setPortfolioId] = useState<string | null>(null);
  const portfolioId = portfolios.find((p) => p.id === selectedDepot)?.id ?? initialPortfolioId;
  // The depot the form opened on came from the scope in view; once changed it is the user's.
  const fromScope =
    initialPortfolioFromScope && portfolioId === initialPortfolioId && portfolios.length > 1;

  return (
    <Tabs value={value} onValueChange={(v: string) => onValueChange(v as NewEntryTab)}>
      {!hideTabList && (
        <TabsList className="flex w-full">
          {visibleTabs.includes("transaction") && (
            <TabsTrigger value="transaction" className="flex-1">
              {tt("tabTransaction")}
            </TabsTrigger>
          )}
          {visibleTabs.includes("corporate-action") && (
            <TabsTrigger value="corporate-action" className="flex-1">
              {tca("link")}
            </TabsTrigger>
          )}
        </TabsList>
      )}
      {visibleTabs.includes("transaction") && (
        <TabsContent value="transaction">
          <AddTransaction
            portfolioId={portfolioId}
            portfolios={portfolios}
            onPortfolioChange={setPortfolioId}
            depotNote={fromScope ? tb("fromScope") : null}
            initial={initialTransaction}
            stickyFooter={stickyFooter}
            onAssistantHandOff={assistantAvailable ? onAssistantHandOff : undefined}
          />
        </TabsContent>
      )}
      {visibleTabs.includes("corporate-action") && (
        <TabsContent value="corporate-action" className="space-y-4">
          <RecordCorporateAction
            portfolioId={portfolioId}
            portfolios={portfolios}
            onPortfolioChange={setPortfolioId}
            stickyFooter={stickyFooter}
            isAdmin={isAdmin}
          />
        </TabsContent>
      )}
    </Tabs>
  );
}
