import { BrandLogo } from "./brand-logo";

/** Desktop-only left brand panel: logo and the headline/subcopy/bullets block that syncs to
 *  the current step. Flat and neutral (DESIGN.md): the dark ground, ink type, no glows or
 *  decorative art. */
export function BrandPanel({
  stepTitle,
  brandHeadline,
  brandSub,
  brandBullets,
}: {
  stepTitle: string;
  brandHeadline: string;
  brandSub: string;
  brandBullets: string[];
}) {
  return (
    <div className="relative flex min-w-0 flex-[1_1_44%] flex-col overflow-hidden bg-brand-panel px-15 py-14 text-white">
      <BrandLogo />

      <div className="mt-auto max-w-105">
        <div key={stepTitle} className="animate-step-in">
          <h1 className="text-display font-light tracking-tight xl:text-hero">{brandHeadline}</h1>
          <p className="mt-4 text-body text-white/62">{brandSub}</p>
          <div className="mt-5.5 flex flex-col gap-2">
            {brandBullets.map((text, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className="mt-1.75 size-1.25 shrink-0 rounded-full bg-brand-mint" />
                <span className="text-xs/normal text-white/72">{text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
