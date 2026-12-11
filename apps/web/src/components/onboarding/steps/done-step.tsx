import { Button } from "@/components/ui/button";
import { Icon, ICONS } from "../icon";

export interface DoneCopy {
  heading: string;
  readySub: string;
  skippedSub: string;
  cta: string;
}

/** Step 5 — Done. Copy is skip-aware: if the user skipped portfolio creation
 *  ("Skip setup" before step 3), it must not claim "Your portfolio is ready" — see
 *  `portfolioCreated`. */
export function DoneStep({
  copy,
  portfolioCreated,
  onFinish,
}: {
  copy: DoneCopy;
  portfolioCreated: boolean;
  onFinish: () => void;
}) {
  return (
    <div className="flex min-h-105 animate-step-in flex-col items-center justify-center text-center">
      <span className="flex size-15 items-center justify-center rounded-box bg-muted">
        <Icon d={ICONS.check} size={28} strokeWidth={2.4} className="text-foreground" />
      </span>
      <h2 className="mt-6 mb-2 text-heading font-medium text-foreground">{copy.heading}</h2>
      <p className="m-0 max-w-70 text-body text-muted-foreground">
        {portfolioCreated ? copy.readySub : copy.skippedSub}
      </p>
      <Button type="button" onClick={onFinish} className="mt-6">
        {copy.cta}
        <Icon d={ICONS.arrowRight} size={16} strokeWidth={2.2} />
      </Button>
    </div>
  );
}
