"use client";

import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Instrument } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResultList, ResultRow } from "@/components/add-transaction-form/result-row";
import { groupSearchRows } from "@/components/add-transaction-form/search-results";
import { marketLabel } from "@/lib/market-label";

/**
 * A picked instrument as a field row (STRUCTURE-add §B4): 3.5rem, symbol · name on the first
 * line, ISIN and currency under it, a clear button on the right, and an optional quiet context
 * line under the row ("You hold 4,700 in this depot").
 */
export function PickedInstrument({
  instrument,
  clearLabel,
  onClear,
  context,
}: {
  instrument: Instrument;
  clearLabel: string;
  onClear: () => void;
  context?: ReactNode;
}) {
  const tMarket = useTranslations("Market");
  const detail = [marketLabel(tMarket, instrument.market), instrument.isin, instrument.currency]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-14 items-center gap-3 rounded-strip bg-muted py-1.5 pl-3.5 pr-1.5 shadow-[inset_0_0_0_1px_var(--line)]">
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-body font-medium">
            {instrument.symbol} · {instrument.displayName ?? instrument.name}
          </span>
          {detail && <span className="truncate text-body-sm text-muted-foreground">{detail}</span>}
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={clearLabel} onClick={onClear}>
          <X className="size-4" />
        </Button>
      </div>
      {context && <p className="px-0.5 text-body-sm text-muted-foreground">{context}</p>}
    </div>
  );
}

/** A reusable search-and-select picker for one instrument. */
export function InstrumentPicker({
  label,
  placeholder,
  selected,
  onSelect,
  search,
  clearLabel,
  context,
}: {
  label: string;
  placeholder: string;
  selected: Instrument | null;
  onSelect: (i: Instrument | null) => void;
  search: (q: string) => Promise<Instrument[]>;
  /** The clear button's name; defaults to the placeholder. */
  clearLabel?: string;
  /** A quiet line under the picked row. */
  context?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Instrument[]>([]);

  const rows = groupSearchRows({
    results,
    discovered: [],
    heldIn: new Map(),
    portfolioId: "",
  }).market.flatMap((r) => (r.kind === "saved" ? [r] : []));

  async function runSearch(q: string) {
    setQuery(q);
    onSelect(null);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    try {
      setResults(await search(q.trim()));
    } catch {
      setResults([]);
    }
  }

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {selected ? (
        <PickedInstrument
          instrument={selected}
          clearLabel={clearLabel ?? placeholder}
          onClear={() => onSelect(null)}
          context={context}
        />
      ) : (
        <>
          <Input
            value={query}
            onChange={(e) => runSearch(e.target.value)}
            placeholder={placeholder}
            aria-label={label}
          />
          {rows.length > 0 && (
            <ResultList>
              {rows.map((r) => (
                <ResultRow
                  key={r.key}
                  item={r.instrument}
                  isin={r.instrument.isin}
                  onPick={() => {
                    onSelect(r.instrument);
                    setResults([]);
                  }}
                />
              ))}
            </ResultList>
          )}
        </>
      )}
    </div>
  );
}
