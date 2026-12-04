import { Icon, ICONS } from "../icon";

const TOUR_ICONS = [
  ICONS.tour.holdings,
  ICONS.tour.activity,
  ICONS.tour.reports,
  ICONS.tour.insights,
  ICONS.tour.profile,
];

export interface WelcomeCopy {
  previewLabel: string;
  previewValue: string;
  previewPill: string;
  previewCaption: string;
  tourSectionLabel: string;
  /** One entry per `TOUR_ICONS`, in order (holdings/activity/reports/insights/profile). */
  tourItems: { label: string; desc: string }[];
}

/** Step 0 — Welcome + "what you'll find inside" tour. Static preview card + 5 tour rows. */
export function WelcomeStep({ copy }: { copy: WelcomeCopy }) {
  return (
    <>
      <div className="mb-5.5 rounded-box bg-muted p-3.5 tab:p-[1.125rem]">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="text-body-sm font-semibold tracking-label text-muted-foreground uppercase">
              {copy.previewLabel}
            </div>
            <div className="tabular mt-1 text-display font-light whitespace-nowrap text-foreground">
              {copy.previewValue}
            </div>
          </div>
          <span className="shrink-0 rounded-pill px-2 text-micro font-semibold tracking-label whitespace-nowrap text-muted-foreground uppercase shadow-[inset_0_0_0_1px_var(--line-strong)]">
            {copy.previewPill}
          </span>
        </div>
        <svg
          viewBox="0 0 70 24"
          width="100%"
          height={30}
          preserveAspectRatio="none"
          className="mt-3.5 block"
          aria-hidden
        >
          <polyline
            points="0,20 10,16 20,18 30,10 40,13 50,6 60,9 70,2"
            fill="none"
            className="stroke-foreground"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="mt-2.5 text-body-sm text-muted-foreground">{copy.previewCaption}</div>
      </div>
      <div className="mb-2 text-body-sm font-semibold tracking-label text-muted-foreground uppercase">
        {copy.tourSectionLabel}
      </div>
      <div className="mb-6.5 flex flex-col divide-y divide-line">
        {copy.tourItems.map((t, i) => (
          <div key={t.label} className="flex items-start gap-3 px-1 py-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-tile bg-muted">
              <Icon d={TOUR_ICONS[i]} size={17} className="text-muted-foreground" />
            </span>
            <div>
              <div className="text-body font-medium text-foreground">{t.label}</div>
              <div className="text-body-sm text-muted-foreground">{t.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
