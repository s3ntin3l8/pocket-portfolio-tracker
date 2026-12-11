import { cn } from "@/lib/utils";
import { resolveBrokerage, monogram, tintFor } from "@/lib/brokerages";

/**
 * Visual identifier for a portfolio's brokerage. Renders the bundled logo when the
 * brokerage is recognized (light/dark variants swapped via Tailwind `dark:` utilities,
 * so no theme JS is needed) in greyscale (DESIGN.md "The Two Jobs Rule": logos carry no colour),
 * otherwise a neutral monogram. Renders nothing
 * for an empty/missing brokerage.
 *
 * Logos live in `public/brokerages/` — see `scripts/fetch-brokerage-icons.ts`.
 *
 * `decorative` hides it from assistive tech (no img role, no name) where an adjacent label
 * already names the broker, so the name is not read twice.
 */
export function BrokerageIcon({
  brokerage,
  className,
  decorative = false,
}: {
  brokerage?: string | null;
  className?: string;
  decorative?: boolean;
}) {
  const name = brokerage?.trim();
  if (!name) return null;

  const box = cn(
    "inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-tile",
    className,
  );
  const def = resolveBrokerage(name);
  const a11y = decorative
    ? ({ "aria-hidden": true } as const)
    : ({ role: "img", "aria-label": name } as const);

  if (def?.icon) {
    const base = `/brokerages/${def.key}`;
    return (
      <span className={cn(box, "bg-muted grayscale")} {...a11y} title={name}>
        {def.icon.variants ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- small bundled static SVG */}
            <img
              src={`${base}-dark.svg`}
              alt=""
              aria-hidden
              className="block size-full p-1 dark:hidden"
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- small bundled static SVG */}
            <img
              src={`${base}-light.svg`}
              alt=""
              aria-hidden
              className="hidden size-full p-1 dark:block"
            />
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- small bundled static SVG
          <img src={`${base}.svg`} alt="" aria-hidden className="size-full p-1" />
        )}
      </span>
    );
  }

  return (
    <span
      className={cn(box, "text-micro font-semibold text-foreground")}
      style={{ backgroundColor: tintFor(name) }}
      {...a11y}
      title={name}
    >
      {monogram(name)}
    </span>
  );
}
