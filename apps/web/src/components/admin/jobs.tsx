"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  LoaderCircle,
  Play,
  RotateCw,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { useSaveToast } from "@/components/ui/save-toast";
import { useMediaQuery } from "@/lib/use-media-query";
import {
  buildTimeline,
  sortJobs,
  summarizeJobs,
  type JobHealth,
  type JobsSummary,
} from "@/lib/admin-jobs-health";
import type { AdminFormat } from "./format";
import { JobHistoryPanel } from "./job-history";
import type { JobRuns } from "./use-job-runs";
import { StatusChip } from "./bits";

/** Receipt GC deletes data when it runs (staged receipts, expired conversations). */
const DELETES_DATA = new Set(["gc-staged-receipts"]);

/** The job's state as a chip: failed, late, running (with fan-out), or nothing when on time. */
export function JobStateChip({
  health,
  runs,
}: {
  health: JobHealth;
  runs: Pick<JobRuns, "pending">;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const entry = runs.pending[health.job.name];
  if (entry && !entry.timedOut) {
    const text = entry.fanOutRemaining
      ? `${ta("jobInProgress")} · ${ta("jobFanOutRemaining", { count: entry.fanOutRemaining })}`
      : entry.inProgress
        ? ta("jobInProgress")
        : ta("jobQueued");
    return <StatusChip icon={<LoaderCircle aria-hidden />}>{text}</StatusChip>;
  }
  if (entry?.timedOut)
    return <StatusChip icon={<Clock aria-hidden />}>{ta("jobPollTimedOut")}</StatusChip>;
  switch (health.state) {
    case "running":
      return (
        <StatusChip icon={<LoaderCircle aria-hidden />}>
          {health.job.fanOutRemaining
            ? `${ta("jobInProgress")} · ${ta("jobFanOutRemaining", { count: health.job.fanOutRemaining })}`
            : ta("jobInProgress")}
        </StatusChip>
      );
    case "failed":
      return (
        <StatusChip tone="alert" icon={<TriangleAlert aria-hidden />}>
          {t("jobFailed")}
        </StatusChip>
      );
    case "late":
      return (
        <StatusChip tone="alert" icon={<Clock aria-hidden />}>
          {t("jobLate", { count: health.missed.length })}
        </StatusChip>
      );
    default:
      return null;
  }
}

/**
 * Run now (and Force where the job supports it). After a run is queued the button stays
 * disabled with the inline "Queued ✓" until the run is done, and a toast says it was queued.
 * Phones get the 44px icon button; the label shows from 760px.
 */
export function JobRunButtons({
  health,
  runs,
  fmt,
  schedulerAvailable,
  compact = false,
}: {
  health: JobHealth;
  runs: Pick<JobRuns, "pending" | "busy" | "failed" | "run">;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
  /** The attention strip's plain "Run now" (no icon-only phone form, no Force). */
  compact?: boolean;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const toast = useSaveToast();
  const { name } = health.job;
  const label = fmt.jobLabel(health.job);
  const busy = runs.busy[name];
  const entry = runs.pending[name];
  const queued = Boolean(entry && !entry.timedOut);
  const running = health.state === "running";
  const disabled = !schedulerAvailable || Boolean(busy) || queued || running;

  const trigger = async (force: boolean) => {
    if (await runs.run(name, force)) toast.done(t("jobQueuedToast", { job: label }));
  };

  const runText =
    busy === "run"
      ? ta("jobRunning")
      : queued
        ? ta("jobQueued")
        : running
          ? ta("jobRunning")
          : ta("jobRunNow");

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {compact ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => void trigger(false)}
          >
            {busy === "run" && <Spinner size="sm" />}
            {queued ? (
              <>
                {t("jobQueuedShort")}
                <Check aria-hidden />
              </>
            ) : (
              ta("jobRunNow")
            )}
          </Button>
        ) : (
          <Button
            type="button"
            variant={running || queued ? "outline" : "default"}
            size="sm"
            disabled={disabled}
            onClick={() => void trigger(false)}
            aria-label={t("jobRunNowFor", { job: label })}
            className="max-tab:size-hit max-tab:px-0"
          >
            {busy === "run" || running ? (
              <Spinner size="sm" />
            ) : queued ? (
              <Check aria-hidden />
            ) : (
              <Play aria-hidden />
            )}
            <span className="max-tab:sr-only">{runText}</span>
          </Button>
        )}
        {!compact && health.job.supportsForce && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => void trigger(true)}
            aria-label={t("jobForceFor", { job: label })}
            className="max-tab:size-hit max-tab:px-0"
          >
            {busy === "force" ? <Spinner size="sm" /> : <RotateCw aria-hidden />}
            <span className="max-tab:sr-only">{t("jobForce")}</span>
          </Button>
        )}
      </div>
      {runs.failed[name] && (
        <span role="alert" className="text-body-sm text-destructive">
          {ta("jobTriggerFailed")}
        </span>
      )}
    </div>
  );
}

/** "12 jobs · 1 failed · 1 late · 1 running", or "12 jobs · none can run". */
export function jobsSummaryText(
  t: ReturnType<typeof useTranslations<"AdminView">>,
  s: JobsSummary,
  schedulerAvailable: boolean,
) {
  return schedulerAvailable
    ? t("jobsSummary", { total: s.total, failed: s.failed, late: s.late, running: s.running })
    : t("jobsNoneCanRun", { total: s.total });
}

function JobRow({
  health,
  runs,
  fmt,
  schedulerAvailable,
  open,
  onToggle,
}: {
  health: JobHealth;
  runs: JobRuns;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
  /** Whether the run history is shown. */
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("AdminView");
  const historyId = React.useId();
  const { job } = health;
  const words = fmt.schedule(job.cron);
  const schedule = words && !schedulerAvailable ? t("jobNotRunning", { schedule: words }) : words;
  const last = health.lastRun
    ? fmt.daysAgo(health.lastRun) > 1
      ? t("timeDaysAgo", { days: fmt.daysAgo(health.lastRun) })
      : fmt.when(health.lastRun)
    : null;
  return (
    <li data-job={job.name} className="rounded-tile px-3 py-3 tab:bg-muted/40">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 tab:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body font-semibold">{fmt.jobLabel(job)}</span>
            {DELETES_DATA.has(job.name) && <StatusChip>{t("jobDeletesData")}</StatusChip>}
          </div>
          <p className="mt-0.5 hidden text-body-sm text-muted-foreground tab:block">
            {fmt.jobDescription(job)}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-3"
            aria-expanded={open}
            aria-controls={historyId}
            aria-label={t("jobHistoryFor", { job: fmt.jobLabel(job) })}
            onClick={onToggle}
          >
            {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            {t("jobHistory")}
          </Button>
        </div>
        <div className="col-start-2 row-span-2 row-start-1 tab:col-start-5 tab:row-span-1">
          <JobRunButtons
            health={health}
            runs={runs}
            fmt={fmt}
            schedulerAvailable={schedulerAvailable}
          />
        </div>
        <div className="hidden min-w-0 tab:block">
          {job.cron && (
            <code className="tabular rounded-pill bg-muted px-2 py-0.5 font-sans text-body-sm">
              {job.cron}
            </code>
          )}
          <div className="mt-1 text-body-sm text-muted-foreground">
            {schedule ?? (job.cron ? null : t("jobNotScheduled"))}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-muted-foreground tab:block">
          <JobStateChip health={health} runs={runs} />
          <div className="tab:mt-1">{last ? t("jobLast", { time: last }) : t("jobNever")}</div>
          {health.next && (
            <div className="tab:hidden">{t("jobNext", { time: fmt.when(health.next) })}</div>
          )}
        </div>
        <div className="hidden text-body-sm text-muted-foreground tab:block">
          {health.next ? t("jobNext", { time: fmt.when(health.next) }) : "—"}
        </div>
      </div>
      <Collapsible open={open} id={historyId}>
        <div className="pt-1">
          <div className="min-w-0 border-t border-line pt-3">
            <JobHistoryPanel name={job.name} history={runs.history} fmt={fmt} />
          </div>
        </div>
      </Collapsible>
    </li>
  );
}

function GroupHeader({ title, count }: { title: string; count: number }) {
  return (
    <li className="flex min-h-10 items-center gap-2 rounded-tile bg-muted px-3 text-body font-semibold">
      {title}
      <span className="tabular font-normal text-muted-foreground">{count}</span>
    </li>
  );
}

/**
 * The jobs table: Needs attention (failed, late), Running, then Scheduled by next run. From
 * 760px the on-time Scheduled group starts as one summary row with Show all; phones list every
 * job (the jobs sub-page is the long list the user opened on purpose).
 */
export function JobsTable({
  health,
  runs,
  fmt,
  schedulerAvailable,
  initiallyExpanded = false,
}: {
  health: JobHealth[];
  runs: JobRuns;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
  initiallyExpanded?: boolean;
}) {
  const t = useTranslations("AdminView");
  const [expanded, setExpanded] = React.useState(initiallyExpanded);
  const listId = React.useId();
  // Phones list every scheduled job; from 760px the on-time group sits behind Show all.
  const wide = useMediaQuery("(min-width: 760px)");
  // Held here, not in the row: a row moves between groups when its job starts or finishes.
  const [openJobs, setOpenJobs] = React.useState<ReadonlySet<string>>(new Set());
  const toggle = (name: string) => {
    const next = new Set(openJobs);
    if (!next.delete(name)) {
      next.add(name);
      runs.history.open(name);
    }
    setOpenJobs(next);
  };
  const sorted = sortJobs(health);
  const attention = sorted.filter((h) => h.state === "failed" || h.state === "late");
  const running = sorted.filter((h) => h.state === "running");
  const scheduled = sorted.filter((h) => !attention.includes(h) && !running.includes(h));
  const summary = summarizeJobs(health);
  const row = (h: JobHealth) => (
    <JobRow
      key={h.job.name}
      health={h}
      runs={runs}
      fmt={fmt}
      schedulerAvailable={schedulerAvailable}
      open={openJobs.has(h.job.name)}
      onToggle={() => toggle(h.job.name)}
    />
  );
  // An open history is never hidden: a job that finishes moves to Scheduled, which opens with it.
  const showAll = expanded || scheduled.some((h) => openJobs.has(h.job.name));
  const scheduledGroup = (
    <>
      <GroupHeader title={t("jobsGroupScheduled")} count={scheduled.length} />
      {scheduled.map((h) => row(h))}
    </>
  );

  return (
    <div className="grid gap-2">
      <div
        aria-hidden
        className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto] gap-x-3 px-3 text-body-sm font-semibold uppercase tracking-label text-muted-foreground tab:grid"
      >
        <span>{t("jobsColJob")}</span>
        <span>{t("jobsColSchedule")}</span>
        <span>{t("jobsColLast")}</span>
        <span>{t("jobsColNext")}</span>
        <span className="w-24" />
      </div>
      {/* An empty list would add a grid gap above the scheduled group; keep it only when it
          has rows or the table itself is empty, matching the single-list spacing. */}
      {(attention.length > 0 || running.length > 0 || scheduled.length === 0) && (
        <ul className="grid gap-2">
          {attention.length > 0 && (
            <>
              <GroupHeader title={t("jobsGroupAttention")} count={attention.length} />
              {attention.map((h) => row(h))}
            </>
          )}
          {running.length > 0 && (
            <>
              <GroupHeader title={t("jobsGroupRunning")} count={running.length} />
              {running.map((h) => row(h))}
            </>
          )}
        </ul>
      )}
      {scheduled.length > 0 &&
        (wide ? (
          // From 760px the scheduled group unmounts while collapsed and animates open/closed;
          // its Show all summary row stays outside the panel.
          <Collapsible open={showAll} id={listId}>
            <div className="grid gap-2">
              <ul className="grid gap-2">{scheduledGroup}</ul>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded
                  aria-controls={listId}
                  onClick={() => {
                    setExpanded(false);
                    const hidden = new Set(scheduled.map((h) => h.job.name));
                    setOpenJobs(new Set([...openJobs].filter((n) => !hidden.has(n))));
                  }}
                >
                  <ChevronUp aria-hidden />
                  {t("jobsShowFewer")}
                </Button>
              </div>
            </div>
          </Collapsible>
        ) : (
          // Phones keep every scheduled job listed. From 760px both the server render (before
          // hydration settles the breakpoint) and a resize to phone use this branch; CSS hides
          // it at 760px where the Collapsible replaces it, so the resting desktop layout matches.
          <ul id={listId} className="grid gap-2 tab:hidden">
            {scheduledGroup}
          </ul>
        ))}
      {scheduled.length > 0 && !showAll && (
        <div className="hidden min-h-11 items-center gap-2 rounded-tile bg-muted pl-3 text-body tab:flex">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">
              {schedulerAvailable
                ? t("jobsCollapsed", { count: scheduled.length })
                : t("jobsCollapsedOff", { count: scheduled.length })}
            </span>
            {summary.nextUp?.next && schedulerAvailable && (
              <span className="text-muted-foreground">
                {" · "}
                {t("jobsNextUp", {
                  job: fmt.jobLabel(summary.nextUp.job),
                  time: fmt.when(summary.nextUp.next),
                })}
              </span>
            )}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={false}
            aria-controls={listId}
            onClick={() => setExpanded(true)}
          >
            <ChevronDown aria-hidden />
            {t("jobsShowAll")}
          </Button>
        </div>
      )}
      <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 text-body-sm text-muted-foreground">
        <span>{t("jobsFootRun")}</span>
        <span>{t("jobsFootForce")}</span>
      </p>
    </div>
  );
}

/**
 * The page lead from 760px: one lane per job across a day back and half a day ahead (UTC),
 * showing its scheduled times, last run, next run, missed runs, a failure and a running job.
 * Built only from `GET /admin/jobs` (cron, last run, in-flight counts), not the run history, so a
 * lane never shows a past run other than the last one.
 */
export function JobsTimeline({
  health,
  now,
  fmt,
  schedulerAvailable,
}: {
  health: JobHealth[];
  now: Date;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
}) {
  const t = useTranslations("AdminView");
  const timeline = buildTimeline(sortJobs(health), now);
  const pct = (f: number) => `${(f * 100).toFixed(3)}%`;
  const dayFmt = new Intl.DateTimeFormat(fmt.locale, { timeZone: "UTC", weekday: "short" });

  const status = (h: JobHealth) => {
    switch (h.state) {
      case "failed":
        return (
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <TriangleAlert className="size-3.5" aria-hidden />
            {t("timelineFailed", { time: h.lastRun ? fmt.time(h.lastRun) : "—" })}
          </span>
        );
      case "late":
        return (
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <Clock className="size-3.5" aria-hidden />
            {t("timelineLateSince", { time: fmt.time(h.missed[0]!) })}
          </span>
        );
      case "running":
        return (
          <span className="inline-flex items-center gap-1.5">
            <LoaderCircle className="size-3.5" aria-hidden />
            {h.job.fanOutRemaining
              ? t("timelineRunning", { count: h.job.fanOutRemaining })
              : t("timelineRunningPlain")}
          </span>
        );
      default:
        return h.next && schedulerAvailable
          ? t("timelineNext", { time: fmt.when(h.next) })
          : h.lastRun
            ? null
            : t("timelineNever");
    }
  };

  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-[11rem_minmax(0,1fr)_12rem] items-end gap-x-3 text-body-sm text-muted-foreground">
        <span />
        <div className="relative h-5" aria-hidden>
          {timeline.marks
            // Leave room for "Now": a mark this close would sit under it.
            .filter((m) => Math.abs(m.at - timeline.now) > 0.045)
            .map((m) => (
              <span
                key={m.time.toISOString()}
                className="absolute -translate-x-1/2 tabular"
                style={{ left: pct(m.at) }}
              >
                {m.day ? dayFmt.format(m.time) : fmt.time(m.time)}
              </span>
            ))}
          <span
            className="absolute -translate-x-1/2 font-semibold text-foreground"
            style={{ left: pct(timeline.now) }}
          >
            {t("timelineNow")}
          </span>
        </div>
        <span />
      </div>
      <ul
        aria-label={t("timelineLabel", {
          from: fmt.when(timeline.start),
          to: fmt.when(timeline.end),
        })}
        className="grid"
      >
        {timeline.lanes.map((lane) => {
          const h = lane.health;
          return (
            <li
              key={h.job.name}
              className="grid min-h-[1.875rem] grid-cols-[11rem_minmax(0,1fr)_12rem] items-center gap-x-3 border-t border-line text-body-sm"
            >
              <span className="truncate">{fmt.jobLabel(h.job)}</span>
              <div className="relative h-full" aria-hidden>
                {/* The lane's base line and "now". */}
                <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                <span
                  className="absolute inset-y-0 w-px bg-foreground"
                  style={{ left: pct(timeline.now) }}
                />
                {lane.dense ? (
                  <span
                    data-mark="dense"
                    className="absolute top-1/2 h-2 -translate-y-1/2 bg-[repeating-linear-gradient(90deg,var(--muted-foreground)_0_1px,transparent_1px_3px)] opacity-60"
                    style={{ left: 0, width: pct(timeline.now) }}
                  />
                ) : (
                  lane.ticks.map((x) => (
                    <span
                      key={x}
                      data-mark="tick"
                      className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-muted-foreground"
                      style={{ left: pct(x) }}
                    />
                  ))
                )}
                {lane.missedFrom !== null && (
                  <span
                    data-mark="missed"
                    className="absolute top-1/2 h-2 -translate-y-1/2 rounded-pill bg-[repeating-linear-gradient(135deg,var(--foreground)_0_1px,transparent_1px_5px)] shadow-[inset_0_0_0_1px_var(--foreground)]"
                    style={{
                      left: pct(lane.missedFrom),
                      width: pct(Math.max(0, timeline.now - lane.missedFrom)),
                    }}
                  />
                )}
                {lane.last !== null &&
                  (h.state === "failed" ? (
                    // The legend's failed mark itself, so a failed run reads by shape, not colour.
                    <TriangleAlert
                      data-mark="failed"
                      aria-hidden
                      className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 bg-card"
                      style={{ left: pct(lane.last) }}
                    />
                  ) : (
                    <span
                      data-mark="last"
                      className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-foreground"
                      style={{ left: pct(lane.last) }}
                    />
                  ))}
                {h.state === "running" && (
                  <span
                    data-mark="running"
                    className="absolute top-1/2 h-1.5 w-4 -translate-y-1/2 rounded-pill bg-muted-foreground"
                    style={{ left: `calc(${pct(timeline.now)} - 1rem)` }}
                  />
                )}
                {lane.next !== null && schedulerAvailable && (
                  <span
                    data-mark="next"
                    className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-background shadow-[inset_0_0_0_1.5px_var(--foreground)]"
                    style={{ left: pct(lane.next) }}
                  />
                )}
                {lane.lastBefore && h.lastRun && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 bg-card pr-1 text-muted-foreground">
                    {t("timelineAgo", { days: fmt.daysAgo(h.lastRun) })}
                  </span>
                )}
              </div>
              <span className="truncate text-muted-foreground">{status(h)}</span>
            </li>
          );
        })}
      </ul>
      <div
        aria-hidden
        className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-body-sm text-muted-foreground"
      >
        <Legend mark={<span className="size-2.5 rounded-pill bg-foreground" />}>
          {t("legendLast")}
        </Legend>
        <Legend
          mark={
            <span className="size-2.5 rounded-pill shadow-[inset_0_0_0_1.5px_var(--foreground)]" />
          }
        >
          {t("legendNext")}
        </Legend>
        <Legend mark={<span className="h-2 w-px bg-muted-foreground" />}>
          {t("legendScheduled")}
        </Legend>
        <Legend
          mark={
            <span className="h-2 w-4 rounded-pill bg-[repeating-linear-gradient(135deg,var(--foreground)_0_1px,transparent_1px_5px)] shadow-[inset_0_0_0_1px_var(--foreground)]" />
          }
        >
          {t("legendMissed")}
        </Legend>
        <Legend mark={<span className="h-1.5 w-4 rounded-pill bg-muted-foreground" />}>
          {t("legendRunning")}
        </Legend>
        <Legend mark={<TriangleAlert className="size-3.5" />}>{t("legendFailed")}</Legend>
      </div>
    </div>
  );
}

function Legend({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {mark}
      {children}
    </span>
  );
}
