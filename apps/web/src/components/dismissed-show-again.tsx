import { cn } from "@/lib/utils";

/** The closing line of a list with hidden rows: "1 dismissed · Show again". */
export function DismissedShowAgain({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-mx-1 inline-flex min-h-hit items-center self-start rounded-pill px-1 text-body-sm text-muted-foreground",
        "underline-offset-4 hover:text-foreground hover:underline",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      {label}
    </button>
  );
}
