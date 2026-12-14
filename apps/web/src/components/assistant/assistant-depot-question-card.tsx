"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PortfolioPicker, type PickablePortfolio } from "@/components/portfolio-picker";
import { DepotName } from "@/components/transactions-table/row-parts";
import { formatDepotLabel, type DepotLabel } from "@/components/assistant/use-depot-directory";
import type { DepotQuestionState } from "@/lib/assistant-chat";
import type { DepotCode } from "@/lib/holdings-map/depot-code";

/** Above this many depots, switch from one button per depot to the shared picker + confirm. */
const PICKER_THRESHOLD = 6;
const MAX_REASON_CHARS = 200;

/**
 * Interactive depot picker card rendered when `ask_depot` runs (`docs/assistant.md` › "Web UI").
 * Shows one button per depot (44 px minimum) up to five depots, or the shared `PortfolioPicker`
 * from six on. Only the newest unanswered question is interactive; answered or superseded cards
 * render as plain text.
 */
export function DepotQuestionCard({
  question,
  depots,
  portfolios,
  depotCodes,
  interactive,
  disabled,
  onChoose,
}: {
  question: DepotQuestionState;
  depots?: Map<string, DepotLabel> | null;
  portfolios?: PickablePortfolio[];
  depotCodes?: Map<string, DepotCode>;
  interactive: boolean;
  disabled?: boolean;
  onChoose?: (portfolioId: string, name: string) => void;
}) {
  const t = useTranslations("Assistant");
  const [selectedId, setSelectedId] = useState("");
  const reason = question.reason?.trim().slice(0, MAX_REASON_CHARS);

  if (question.answered === "superseded" || (!question.answered && !interactive)) {
    return (
      <div className="space-y-1 text-body-sm text-muted-foreground">
        <p className="font-medium text-foreground">{t("depotQuestion.title")}</p>
        {reason && <p className="break-words">{reason}</p>}
      </div>
    );
  }

  if (question.answered) {
    const chosen = depots?.get(question.answered.portfolioId);
    return (
      <div
        role="group"
        aria-label={t("depotQuestion.title")}
        className="grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-box px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line-strong)]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
          <span className="text-muted-foreground">{t("depotQuestion.title")}</span>
          <span className="font-medium">{t("depotQuestion.chosen")}</span>
        </div>
        <DepotName
          name={chosen ? formatDepotLabel(chosen) : question.answered.name}
          code={chosen?.code}
          className="text-body font-medium"
        />
      </div>
    );
  }

  const ids = new Set(question.portfolios.map((p) => p.id));
  const usePicker = question.portfolios.length >= PICKER_THRESHOLD;
  const pickable = (portfolios ?? []).filter((p) => ids.has(p.id));
  const selectedLabel = depots?.get(selectedId) ?? pickable.find((p) => p.id === selectedId);

  return (
    <div
      role="group"
      aria-label={t("depotQuestion.title")}
      className="grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-box px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line-strong)]"
    >
      <div className="space-y-1">
        <p className="text-body-sm font-medium">{t("depotQuestion.title")}</p>
        {reason && <p className="break-words text-body-sm text-muted-foreground">{reason}</p>}
      </div>

      {usePicker ? (
        <div className="flex flex-wrap items-center gap-2">
          <PortfolioPicker
            portfolios={pickable}
            value={selectedId}
            onChange={setSelectedId}
            ariaLabel={t("depotQuestion.title")}
            placeholder={t("depotQuestion.choose")}
            depotCodes={depotCodes?.size ? depotCodes : undefined}
            triggerClassName="h-auto min-h-hit max-w-full flex-1 justify-between rounded-box bg-transparent px-3 py-2 text-body font-normal shadow-[inset_0_0_0_1px_var(--line-strong)]"
          />
          <Button
            type="button"
            size="sm"
            className="min-h-hit"
            disabled={disabled || !selectedId || !selectedLabel}
            onClick={() => {
              if (selectedId && selectedLabel) onChoose?.(selectedId, selectedLabel.name);
            }}
          >
            {t("depotQuestion.use")}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          {question.portfolios.map((p) => {
            const label = depots?.get(p.id);
            const fallbackName = pickable.find((x) => x.id === p.id)?.name ?? p.id;
            const displayName = label ? formatDepotLabel(label) : fallbackName;
            const replyName = label?.name ?? fallbackName;
            return (
              <Button
                key={p.id}
                type="button"
                variant="outline"
                className="h-auto min-h-hit w-full justify-start px-3 py-2 text-left font-normal"
                disabled={disabled}
                onClick={() => onChoose?.(p.id, replyName)}
              >
                <DepotName name={displayName} code={label?.code} />
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
