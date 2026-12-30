"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Inline Retry for `<DataState>`: re-runs the server loaders via `router.refresh()`, or calls
 * `onRetry` for data a client component loaded itself.
 * With `retryAfter` it is disabled and shows a live countdown until the API's rate-limit
 * window has passed.
 */
export function DataStateRetry({
  retryAfter,
  onRetry,
}: {
  retryAfter?: number | null;
  onRetry?: () => void;
}) {
  const t = useTranslations("DataState");
  const router = useRouter();
  const [elapsed, setElapsed] = useState(0);
  const remaining = Math.max(0, (retryAfter && retryAfter > 0 ? retryAfter : 0) - elapsed);

  // One interval for the component's lifetime (not a timeout re-armed every second); it
  // stops itself once the wait has elapsed.
  const total = retryAfter && retryAfter > 0 ? retryAfter : 0;
  useEffect(() => {
    if (total <= 0) return;
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      setElapsed(ticks);
      if (ticks >= total) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [total]);

  return (
    <Button
      variant="outline"
      disabled={remaining > 0}
      onClick={() => (onRetry ? onRetry() : router.refresh())}
    >
      <RefreshCw className="size-4" />
      {remaining > 0 ? t("retryIn", { seconds: remaining }) : t("retry")}
    </Button>
  );
}
