import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { useSlidingPill } from "@/components/ui/sliding-pill";
import { Icon, ICONS } from "../icon";
import { choiceCardClass } from "../choice-card";
import { FieldLabel, FieldError, GLASS_INPUT } from "./field";

const BROKERAGE_LIST = [
  "Trade Republic",
  "Interactive Brokers",
  "DKB",
  "Coinbase",
  "Degiro",
  "Scalable Capital",
  "Bitpanda",
];

const CURRENCY_OPTIONS = ["IDR", "USD", "EUR", "SGD"];

export interface PortfolioCopy {
  nameLabel: string;
  namePlaceholder: string;
  brokerageLabel: string;
  brokerageOptional: string;
  brokeragePlaceholder: string;
  currencyLabel: string;
  cashLabel: string;
  cashInvestOnly: string;
  cashInvestOnlyDesc: string;
  cashSavings: string;
  cashSavingsDesc: string;
  cashHelper: string;
}

export function PortfolioStep({
  copy,
  portfolioName,
  portfolioNameError,
  onPortfolioNameChange,
  brokerageValue,
  brokerageOpen,
  onBrokerageChange,
  onBrokerageFocus,
  onBrokerageToggle,
  onBrokerageBlur,
  onSelectBrokerage,
  currency,
  onCurrencyChange,
  cashCounted,
  onCashCountedChange,
}: {
  copy: PortfolioCopy;
  portfolioName: string;
  portfolioNameError?: string;
  onPortfolioNameChange: (value: string) => void;
  brokerageValue: string;
  brokerageOpen: boolean;
  onBrokerageChange: (value: string) => void;
  onBrokerageFocus: () => void;
  onBrokerageToggle: () => void;
  onBrokerageBlur: () => void;
  onSelectBrokerage: (name: string) => void;
  currency: string;
  onCurrencyChange: (code: string) => void;
  cashCounted: boolean;
  onCashCountedChange: (value: boolean) => void;
}) {
  const currencySwitchRef = useSlidingPill<HTMLDivElement>();
  const cashOptions = [
    { key: false as const, title: copy.cashInvestOnly, desc: copy.cashInvestOnlyDesc },
    { key: true as const, title: copy.cashSavings, desc: copy.cashSavingsDesc },
  ];
  const q = brokerageValue.trim().toLowerCase();
  const matches = BROKERAGE_LIST.filter((name) => !q || name.toLowerCase().includes(q));

  return (
    <>
      <div className="mb-4.5">
        <FieldLabel>{copy.nameLabel}</FieldLabel>
        <Input
          className={GLASS_INPUT}
          aria-invalid={portfolioNameError ? true : undefined}
          aria-label={copy.nameLabel}
          placeholder={copy.namePlaceholder}
          value={portfolioName}
          onChange={(e) => onPortfolioNameChange(e.target.value)}
        />
        {portfolioNameError && <FieldError>{portfolioNameError}</FieldError>}
      </div>

      <div className="relative mb-4.5">
        <FieldLabel>
          {copy.brokerageLabel}{" "}
          <span className="text-muted-foreground/80">{copy.brokerageOptional}</span>
        </FieldLabel>
        <div className="relative">
          <Input
            className={cn(GLASS_INPUT, "pr-10")}
            aria-label={copy.brokerageLabel}
            placeholder={copy.brokeragePlaceholder}
            value={brokerageValue}
            onChange={(e) => onBrokerageChange(e.target.value)}
            onFocus={onBrokerageFocus}
            onBlur={onBrokerageBlur}
          />
          <button
            type="button"
            aria-label={copy.brokerageLabel}
            aria-expanded={brokerageOpen}
            onClick={onBrokerageToggle}
            className="absolute top-0 right-0 flex h-full w-11 cursor-pointer items-center justify-center rounded-pill text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <svg
              width={16}
              height={16}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn("transition-transform duration-150", brokerageOpen && "rotate-180")}
              aria-hidden
            >
              <path d={ICONS.chevronDown} />
            </svg>
          </button>
        </div>
        {brokerageOpen && (
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-10 max-h-56 overflow-y-auto rounded-tile bg-popover p-1.5 shadow-modal">
            {matches.map((name) => (
              <button
                key={name}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelectBrokerage(name);
                }}
                className="flex min-h-hit w-full cursor-pointer items-center gap-2.5 rounded-tile px-2.5 text-left transition-colors hover:bg-muted"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-tile bg-muted">
                  <Icon d={ICONS.building} size={14} className="text-muted-foreground" />
                </span>
                <span className="text-body font-medium text-foreground">{name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-5.5">
        <FieldLabel className="mb-2">{copy.currencyLabel}</FieldLabel>
        {/* The shared segmented switch's look (DESIGN.md), kept as plain toggle buttons. */}
        <div ref={currencySwitchRef} className={cn(SEGMENTED, "w-full")}>
          {CURRENCY_OPTIONS.map((code) => {
            const selected = code === currency;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={selected}
                data-state={selected ? "on" : "off"}
                onClick={() => onCurrencyChange(code)}
                className={cn(SEGMENT_ITEM, "flex-1 px-2")}
              >
                {code}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-2">
        <FieldLabel className="mb-2">{copy.cashLabel}</FieldLabel>
        <div className="flex flex-col gap-2.5">
          {cashOptions.map((o) => {
            const selected = o.key === cashCounted;
            return (
              <button
                key={String(o.key)}
                type="button"
                onClick={() => onCashCountedChange(o.key)}
                className={choiceCardClass(selected)}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <span className="text-body font-medium text-foreground">{o.title}</span>
                  {selected && (
                    <Icon d={ICONS.check} size={17} strokeWidth={2.4} className="text-foreground" />
                  )}
                </div>
                <p className="mt-1 text-body-sm text-muted-foreground">{o.desc}</p>
              </button>
            );
          })}
        </div>
        <p className="mx-0.5 mt-2.5 text-body-sm text-muted-foreground">{copy.cashHelper}</p>
      </div>
    </>
  );
}
