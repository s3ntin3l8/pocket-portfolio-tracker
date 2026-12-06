"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { useInterval } from "@/lib/use-interval";

export interface PortfolioSyncConfig {
  initialSyncing: boolean;
}

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 300_000; // 5 min — same ceiling as runner exportTimeoutMs

/**
 * Headless — no rendered output. Polls the TR/IBKR sync status while a sync is in flight and
 * calls `router.refresh()` once it finishes, so the Accounts list (whose rows read the
 * connection server-side) shows the new state and values without a manual reload; a failed
 * sync shows the translated error toast. The depot page needs none: its connection sections
 * poll on their own while it is open. Visible ticks only (`useInterval` pauses on a hidden
 * tab), up to the same 5 min ceiling as the runner's export timeout.
 */
export function PortfolioSyncWatcher({
  trSync,
  ibkrSync,
}: {
  trSync?: PortfolioSyncConfig;
  ibkrSync?: PortfolioSyncConfig;
}) {
  const ttr = useTranslations("TradeRepublic");
  const tibkr = useTranslations("InteractiveBrokers");
  const api = useApiClient();
  const router = useRouter();

  // Each poller runs only while its sync is in flight and the tab is visible
  // (`useInterval` pauses on `document.hidden`). Visible ticks, not wall-clock, count
  // toward the 5 min ceiling — a backgrounded tab never burns the budget.
  const [trPolling, setTrPolling] = useState(Boolean(trSync?.initialSyncing));
  const [ibkrPolling, setIbkrPolling] = useState(Boolean(ibkrSync?.initialSyncing));
  const trTicks = useRef(0);
  const ibkrTicks = useRef(0);

  // A later `router.refresh()` can flip `initialSyncing` false -> true without remounting
  // us (an in-place sync start); the useState initializers above only see mount-time
  // props. Adjust state during render on the flip (React's "derive from props" pattern)
  // instead of ignoring it.
  const trSyncing = Boolean(trSync?.initialSyncing);
  const ibkrSyncing = Boolean(ibkrSync?.initialSyncing);
  const [seenTrSyncing, setSeenTrSyncing] = useState(trSyncing);
  const [seenIbkrSyncing, setSeenIbkrSyncing] = useState(ibkrSyncing);
  if (seenTrSyncing !== trSyncing) {
    setSeenTrSyncing(trSyncing);
    if (trSyncing) setTrPolling(true);
  }
  if (seenIbkrSyncing !== ibkrSyncing) {
    setSeenIbkrSyncing(ibkrSyncing);
    if (ibkrSyncing) setIbkrPolling(true);
  }

  useInterval(
    async () => {
      trTicks.current += 1;
      if (trTicks.current * POLL_INTERVAL_MS > POLL_TIMEOUT_MS) {
        setTrPolling(false);
        toast.error(ttr("errors.tr_sync_failed"));
        return;
      }
      try {
        const conn = await api.getTrConnection();
        if (!conn.syncing) {
          setTrPolling(false);
          // `lastError` is server-side/English diagnostic text — show our translated copy.
          if (conn.lastError) toast.error(ttr("errors.tr_sync_failed"));
          else router.refresh();
        }
      } catch {
        // transient — keep polling
      }
    },
    trPolling ? POLL_INTERVAL_MS : null,
  );

  useInterval(
    async () => {
      ibkrTicks.current += 1;
      if (ibkrTicks.current * POLL_INTERVAL_MS > POLL_TIMEOUT_MS) {
        setIbkrPolling(false);
        toast.error(tibkr("errors.ibkr_sync_failed"));
        return;
      }
      try {
        const conn = await api.getIbkrConnection();
        if (!conn.syncing) {
          setIbkrPolling(false);
          if (conn.lastError) toast.error(tibkr("errors.ibkr_sync_failed"));
          else router.refresh();
        }
      } catch {
        // transient — keep polling
      }
    },
    ibkrPolling ? POLL_INTERVAL_MS : null,
  );

  return null;
}
