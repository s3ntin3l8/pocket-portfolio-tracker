import { Icon, ICONS } from "../icon";
import { choiceCardClass } from "../choice-card";

export interface TaxOptionCopy {
  code: "DE" | "ID";
  name: string;
  desc: string;
}

/** Step 2 — Tax regime: DE / ID selectable cards. */
export function TaxStep({
  options,
  taxRegime,
  onSelect,
}: {
  options: TaxOptionCopy[];
  taxRegime: "DE" | "ID";
  onSelect: (regime: "DE" | "ID") => void;
}) {
  return (
    <div className="mb-6.5 flex flex-col gap-2.5">
      {options.map((o) => {
        const selected = o.code === taxRegime;
        return (
          <button
            key={o.code}
            type="button"
            onClick={() => onSelect(o.code)}
            className={choiceCardClass(selected)}
          >
            <div className="flex items-center justify-between gap-2.5">
              <span className="flex items-center gap-2.5">
                <span className="rounded-pill px-2 text-micro font-semibold tracking-label text-muted-foreground uppercase shadow-[inset_0_0_0_1px_var(--line-strong)]">
                  {o.code}
                </span>
                <span className="text-body font-medium text-foreground">{o.name}</span>
              </span>
              {selected && (
                <Icon d={ICONS.check} size={18} strokeWidth={2.4} className="text-foreground" />
              )}
            </div>
            <p className="mt-1.5 text-body-sm text-muted-foreground">{o.desc}</p>
          </button>
        );
      })}
    </div>
  );
}
