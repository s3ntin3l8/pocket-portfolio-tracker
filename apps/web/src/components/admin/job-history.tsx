"use client";

import type * as React from "react";
import { useTranslations } from "next-intl";
import { Ban, Check, Clock, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";
import type { AdminJobRun, AdminJobTimeline } from "@portfolio/api-client";
import { DataState } from "@/components/data-state";
import { Spinner } from "@/components/ui/spinner";
import { classifyFailure, retryAfterOf } from "@/lib/data-status";
import type { AdminFormat } from "./format";
import type { JobHistory } from "./use-job-runs";

/** How many of the window's scheduled times are listed (the API returns up to 50). */
const UPCOMING_SHOWN = 5;

const STATUS_ICON: Record<AdminJobRun["status"], LucideIcon> = {
  queued: Clock,
  running: LoaderCircle,
  completed: Check,
  failed: TriangleAlert,
  cancelled: Ban,
};

const STATUS_KEY = {
  queued: "runStatus.queued",
  running: "runStatus.running",
  completed: "runStatus.completed",
  failed: "runStatus.failed",
  cancelled: "runStatus.cancelled",
} as const satisfies Record<AdminJobRun["status"], string>;

const TRIGGER_KEY = {
  scheduled: "runTrigger.scheduled",
  manual: "runTrigger.manual",
  other: "runTrigger.other",
} as const satisfies Record<AdminJobRun["trigger"], string>;

/** One job's run history (`GET /admin/jobs/runs`): late, missed slots, next runs and runs. */
export function JobHistoryPanel({
  name,
  history,
  fmt,
}: {
  name: string;
  history: JobHistory;
  fmt: AdminFormat;
}) {
  const t = useTranslations("AdminView");
  const { data, error } = history;

  if (error) {
    const failure = classifyFailure(error);
    return (
      <DataState
        status={failure.status}
        retryAfter={retryAfterOf(failure)}
        onRetry={history.reload}
      />
    );
  }
  if (!data) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex items-center gap-2 text-body-sm text-muted-foreground"
      >
        <Spinner size="sm" />
        {t("jobHistoryLoading")}
      </div>
    );
  }

  const timeline: AdminJobTimeline | undefined = data.jobs.find((j) => j.name === name);
  const when = (iso: string) => fmt.when(new Date(iso));
  const unlisted = timeline?.hourly.reduce((n, h) => n + h.count, 0) ?? 0;
  const unlistedFailed = timeline?.hourly.reduce((n, h) => n + h.failed, 0) ?? 0;

  return (
    <div className="grid gap-3 text-body-sm">
      {timeline?.late && timeline.lateSince && (
        <p className="inline-flex items-center gap-1.5 font-semibold">
          <Clock className="size-3.5 shrink-0" aria-hidden />
          {t("jobHistoryLateSince", { time: when(timeline.lateSince) })}
        </p>
      )}
      {timeline && timeline.missed.length > 0 && (
        <Block title={t("jobHistoryMissed")}>
          <ul className="grid gap-1">
            {timeline.missed.map((m) => (
              <li key={m.from} className="tabular">
                {t("jobHistoryMissedRange", {
                  count: m.count,
                  from: when(m.from),
                  to: when(m.to),
                })}
              </li>
            ))}
          </ul>
        </Block>
      )}
      <Block title={t("jobHistoryNext")}>
        {!data.schedulerAvailable ? (
          <p className="text-muted-foreground">{t("attentionSchedulerOff")}</p>
        ) : timeline && timeline.upcoming.length > 0 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {timeline.upcoming.slice(0, UPCOMING_SHOWN).map((u) => (
              <li key={u} className="tabular">
                {when(u)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("jobHistoryNextNone")}</p>
        )}
      </Block>
      <Block title={t("jobHistoryRuns")}>
        {timeline && timeline.runs.length > 0 ? (
          <ul className="grid">
            {timeline.runs.map((r) => {
              const Icon = STATUS_ICON[r.status];
              return (
                <li key={r.id} className="grid gap-0.5 border-t border-line py-1.5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                    <span className="tabular">{when(r.createdAt)}</span>
                    <span
                      className={
                        r.status === "failed"
                          ? "inline-flex items-center gap-1.5 font-semibold"
                          : "inline-flex items-center gap-1.5"
                      }
                    >
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      {t(STATUS_KEY[r.status])}
                    </span>
                    <span className="text-muted-foreground">{t(TRIGGER_KEY[r.trigger])}</span>
                  </div>
                  {r.error && <p className="wrap-anywhere text-muted-foreground">{r.error}</p>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("jobHistoryNoRuns")}</p>
        )}
        {timeline?.runsTruncated && (
          <p className="text-muted-foreground">
            {t("jobHistoryMore", { count: unlisted, failed: unlistedFailed })}
          </p>
        )}
      </Block>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="font-semibold uppercase tracking-label text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
