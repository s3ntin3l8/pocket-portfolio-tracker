"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { apiErrorCode, type ApiClient } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import { SettingsGroup } from "@/components/settings-page/parts";

/** The slice of the API client this panel needs (injectable for tests). */
export type HistoryRecheckClient = Pick<ApiClient, "triggerMyBackfill">;

type State =
  | { status: "idle" }
  | { status: "running" }
  | { status: "queued" }
  | { status: "error"; reason: "already_queued" | "rate_limited" | "unavailable" | "other" };

/**
 * Settings › Maintenance › Price history: asks the API to re-run the history backfill for the
 * caller's own portfolios. The retry option and the button sit on the group's heading row from
 * 760px (under the heading on phones). Fire-and-forget: "queued" means the job was accepted, not
 * that it has finished (there is no per-user job status).
 */
export function HistoryRecheckPanel({ client }: { client: HistoryRecheckClient }) {
  const t = useTranslations("Settings");
  const [state, setState] = useState<State>({ status: "idle" });
  const [retryDeadFeeds, setRetryDeadFeeds] = useState(false);

  async function run() {
    if (state.status === "running") return;
    setState({ status: "running" });
    try {
      await client.triggerMyBackfill({ retryDeadFeeds });
      setState({ status: "queued" });
    } catch (err) {
      const code = apiErrorCode(err);
      setState({
        status: "error",
        reason:
          code === "already_in_flight"
            ? "already_queued"
            : code === "backfill_rate_limited"
              ? "rate_limited"
              : code === "scheduler_unavailable"
                ? "unavailable"
                : "other",
      });
    }
  }

  return (
    <SettingsGroup
      title={t("historyRecheckTitle")}
      wrapAction
      action={
        <div className="flex flex-col items-start gap-2 tab:flex-row tab:items-center tab:gap-4">
          <label className="flex min-h-hit cursor-pointer items-center gap-3 text-body">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-foreground"
              checked={retryDeadFeeds}
              onChange={(e) => setRetryDeadFeeds(e.target.checked)}
            />
            {t("historyRecheckRetryDead")}
          </label>
          <Button variant="outline" size="sm" onClick={run} disabled={state.status === "running"}>
            {state.status === "running" ? (
              <>
                <Spinner className="size-4" />
                {t("historyRecheckRunning")}
              </>
            ) : (
              t("historyRecheckRun")
            )}
          </Button>
        </div>
      }
    >
      <p className="text-body-sm text-muted-foreground tab:hidden">{t("historyRecheckHint")}</p>

      <div aria-live="polite">
        {state.status === "queued" && (
          <p className="text-body-sm text-muted-foreground">{t("historyRecheckQueued")}</p>
        )}
        {state.status === "error" && (
          <ErrorBanner>
            {state.reason === "already_queued"
              ? t("historyRecheckAlreadyQueued")
              : state.reason === "rate_limited"
                ? t("historyRecheckRateLimited")
                : state.reason === "unavailable"
                  ? t("historyRecheckUnavailable")
                  : t("historyRecheckError")}
          </ErrorBanner>
        )}
      </div>
    </SettingsGroup>
  );
}
