"use client";

import { Info, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { GainSummary } from "@portfolio/api-client";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn, formatNetWorth } from "@/lib/utils";

const FIELDS = [
  { key: "value", label: "fieldValue", def: "fieldValueDef" },
  { key: "costOfOpen", label: "fieldCostOfOpen", def: "fieldCostOfOpenDef" },
  { key: "netContributed", label: "fieldNetContributed", def: "fieldNetContributedDef" },
  { key: "unrealized", label: "fieldUnrealized", def: "fieldUnrealizedDef" },
  { key: "realized", label: "fieldRealized", def: "fieldRealizedDef" },
  { key: "income", label: "fieldIncome", def: "fieldIncomeDef" },
] as const;

/**
 * The "how is this gain calculated?" explainer opened from both headline gain figures
 * (Holdings rail, Savings stats; audit G2). One `DialogContent` tree at every width — the
 * `Dialog` is a small blocking-info card, not a task flow, so it stays a centered card
 * instead of taking the screen on mobile. Lists every {@link GainSummary} field with this
 * scope's amount and a one-line definition.
 *
 * `variant="icon-on-phone"` (the Holdings Total box) draws the trigger below 760px as a bare info
 * icon beside the basis label (`GainFigure`'s `basisAction`): a 44px target whose negative margins
 * leave it the height of the label line. From 760px it is the same text button as `text`.
 */
export function GainExplainer({
  gain,
  variant = "text",
}: {
  gain: GainSummary;
  variant?: "text" | "icon-on-phone";
}) {
  const t = useTranslations("Gain");
  const iconOnPhone = variant === "icon-on-phone";
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={iconOnPhone ? t("explainerTrigger") : undefined}
          className={cn(
            "flex min-h-6 w-fit items-center gap-1 text-micro font-semibold text-text-2 underline-offset-2 hover:text-foreground hover:underline",
            iconOnPhone &&
              "max-tab:relative max-tab:-mb-[14px] max-tab:-ml-[11px] max-tab:-mt-[13px] max-tab:size-hit max-tab:shrink-0 max-tab:justify-center max-tab:rounded-pill tab:mt-2",
          )}
        >
          <Info className="size-3.5" aria-hidden />
          {iconOnPhone ? (
            <span className="max-tab:hidden">{t("explainerTrigger")}</span>
          ) : (
            t("explainerTrigger")
          )}
        </button>
      </DialogTrigger>
      {/* The title row (with the close button) and the assistant button stay put; only the
          middle scrolls, so neither end of the card is ever out of reach. */}
      <DialogContent
        size="md"
        fullScreenOnMobile={false}
        className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 border-b border-line py-4 pl-6 pr-12">
          <DialogTitle>{t("explainerTitle")}</DialogTitle>
        </DialogHeader>
        {/* Focusable, so a keyboard can scroll it: nothing inside takes focus. */}
        <div
          tabIndex={0}
          data-slot="gain-explainer-body"
          className="min-h-0 flex-1 overflow-y-auto px-6 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <div className="flex flex-col gap-4">
            <DialogDescription>{t("explainerIntro")}</DialogDescription>
            <GainExplainerText gain={gain} />
          </div>
        </div>
        <AskAssistantButton className="mx-6 my-4 shrink-0" />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The explainer's content: every {@link GainSummary} field with its definition, the two bases
 * and this scope's boundary, then the assistant hand-off. Rendered by Reports › Savings'
 * `?explain=1` side overlay; the dialog above composes the same two parts around its own scroller.
 */
export function GainExplainerBody({ gain }: { gain: GainSummary }) {
  return (
    <>
      <GainExplainerText gain={gain} />
      <AskAssistantButton className="self-start" />
    </>
  );
}

/** Closes the surrounding Radix dialog, then hands the question to the assistant panel. */
function AskAssistantButton({ className }: { className: string }) {
  const t = useTranslations("Assistant");
  const assistant = useAssistant();
  if (!assistant.available) return null;
  return (
    <DialogClose asChild>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={className}
        onClick={() => assistant.open(t("explainGainPrompt"))}
      >
        <Sparkles />
        {t("explainGain")}
      </Button>
    </DialogClose>
  );
}

function GainExplainerText({ gain }: { gain: GainSummary }) {
  const t = useTranslations("Gain");
  const locale = useLocale();
  const boundaryNote =
    gain.boundary === "inside"
      ? t("boundaryInside")
      : gain.boundary === "outside"
        ? t("boundaryOutside")
        : t("boundaryMixed");

  return (
    <>
      <dl className="space-y-3">
        {FIELDS.map((f) => (
          // dt and dd sit directly in the item (a nested wrapper breaks the list's semantics).
          <div
            key={f.key}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-line pt-3 first:border-t-0 first:pt-0"
          >
            <dt className="text-sm font-medium">{t(f.label)}</dt>
            <dd className="tabular text-sm font-medium">
              {formatNetWorth(gain[f.key], gain.displayCurrency, locale)}
            </dd>
            <dd className="col-span-2 mt-0.5 text-xs text-text-2">{t(f.def)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-text-2">{t("holdingsGainLine")}</p>
      <p className="text-xs text-text-2">{t("savingsGainLine")}</p>
      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-text-2">{boundaryNote}</p>
    </>
  );
}
