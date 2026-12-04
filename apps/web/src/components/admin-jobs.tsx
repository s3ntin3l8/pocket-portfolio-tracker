"use client";

import { Card } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/tooltip";
import { useState, useRef } from "react";
import { useApiClient } from "@/lib/api";
import { useInterval } from "@/lib/use-interval";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { AdminJob } from "@portfolio/api-client";

function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

/** The last run's status as a neutral outline pill (DESIGN.md: no status colours); a failed
 *  run reads in the error red, like any other error the app reports. */
function StatusBadge({ status }: { status: AdminJob["lastStatus"] }) {
  const t = useTranslations("Admin");
  if (!status) return <span className="text-body-sm text-muted-foreground">—</span>;
  const failed = status === "failed";
  return (
    <span
      className={cn(
        "shrink-0 rounded-pill px-2.5 py-0.5 text-micro font-semibold uppercase tracking-label shadow-[inset_0_0_0_1px_var(--line-strong)]",
        failed ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {failed ? t("jobStatusFailed") : t("jobStatusCompleted")}
    </span>
  );
}

interface TriggerButtonProps {
  name: string;
  supportsForce?: boolean;
  onTriggered: (priorLastRunAt: string | null, force: boolean) => void;
  currentLastRunAt: string | null;
}

function TriggerButton({ name, supportsForce, onTriggered, currentLastRunAt }: TriggerButtonProps) {
  const t = useTranslations("Admin");
  const api = useApiClient();
  const [pending, setPending] = useState(false);
  const [forcePending, setForcePending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function trigger(force: boolean) {
    setError(null);
    if (force) setForcePending(true);
    else setPending(true);
    try {
      await api.triggerAdminJob(name, force ? { force: true } : undefined);
      onTriggered(currentLastRunAt, force);
    } catch {
      setError(t("jobTriggerFailed"));
    } finally {
      if (force) setForcePending(false);
      else setPending(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => void trigger(false)}
          disabled={pending || forcePending}
        >
          {pending && <Spinner size="sm" />}
          {pending ? t("jobRunning") : t("jobRunNow")}
        </Button>
        {supportsForce && (
          <InfoTip label={t("jobForce")}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void trigger(true)}
              disabled={pending || forcePending}
              aria-label={t("jobForce")}
            >
              {forcePending && <Spinner size="sm" />}
              {forcePending ? t("jobRunning") : t("jobForce")}
            </Button>
          </InfoTip>
        )}
      </div>
      {error && <span className="text-body-sm text-destructive">{error}</span>}
    </div>
  );
}

interface PendingEntry {
  priorLastRunAt: string | null;
  timedOut?: boolean;
  /** In-flight count on the job's own queue, as of the last poll. */
  inProgress?: number;
  /** For a job that fans out per-portfolio (backfill-stale-history → backfill-portfolio,
   *  see #745): in-flight count on the fan-out queue, as of the last poll. */
  fanOutRemaining?: number;
}

const POLL_INTERVAL_MS = 3_000;
/**
 * Safety-net ceiling, not the expected completion time — a job that reports real
 * inProgress/fanOutRemaining counts keeps polling past this as long as those counts are
 * moving, since it means the harness knows it's still doing something. This only trips
 * for a job that never reports progress at all (older API build) or one that's genuinely
 * wedged. ~2 minutes at the 3s poll interval — long enough that a real force re-run's
 * per-portfolio fan-out (#745) isn't mistaken for stuck.
 */
const MAX_POLLS = 40;

interface AdminJobsProps {
  initialJobs: AdminJob[];
  schedulerAvailable: boolean;
}

/**
 * One box of job rows (DESIGN.md "Boxes", rows divided by a 1px line) with a neutral status
 * pill, a primary "Run now" and an outline "Force re-run". The poll-for-completion state
 * machine (queued/timed-out) is unchanged, just restyled.
 */
export function AdminJobs({ initialJobs, schedulerAvailable }: AdminJobsProps) {
  const t = useTranslations("Admin");
  const api = useApiClient();
  const [jobs, setJobs] = useState<AdminJob[]>(initialJobs);
  const [pending, setPending] = useState<Record<string, PendingEntry>>({});
  const pollCounts = useRef<Record<string, number>>({});

  const hasPending = Object.values(pending).some((e) => !e.timedOut);

  // Polls only while a job is pending and the tab is visible (`useInterval` pauses on
  // `document.hidden`).
  useInterval(
    async () => {
      let fresh: AdminJob[] | null = null;
      try {
        const result = await api.getAdminJobs();
        fresh = result.jobs;
      } catch {
        return;
      }

      setPending((prev) => {
        const next = { ...prev };
        for (const [name, entry] of Object.entries(prev)) {
          if (entry.timedOut) continue;
          const freshJob = fresh?.find((j) => j.name === name);

          if (!freshJob) {
            delete next[name];
            delete pollCounts.current[name];
            continue;
          }

          const inProgress = freshJob.inProgress ?? 0;
          const fanOutRemaining = freshJob.fanOutRemaining ?? 0;
          const remaining = inProgress + fanOutRemaining;
          const finished = remaining === 0 && freshJob.lastRunAt !== entry.priorLastRunAt;

          if (finished) {
            delete next[name];
            delete pollCounts.current[name];
            continue;
          }

          // Reset the timeout counter whenever the backend reports ANY in-flight/fan-out
          // work, not just when that count has strictly decreased since the last poll —
          // a large force re-run's hundreds of portfolios can hold a flat or even
          // temporarily rising `remaining` for many polls in a row while genuinely
          // working (they don't drain one at a time in lockstep with our 3s interval).
          // Requiring a decrease made a real large fan-out false-timeout at MAX_POLLS
          // even though the server was actively reporting progress the whole time. The
          // counter only ever advances when `remaining` is 0 (i.e. the server reports no
          // tracked work at all) — that's the "older API build or genuinely wedged" case
          // MAX_POLLS' own doc comment describes.
          pollCounts.current[name] = remaining > 0 ? 0 : (pollCounts.current[name] ?? 0) + 1;

          next[name] =
            pollCounts.current[name] >= MAX_POLLS
              ? { ...entry, timedOut: true }
              : { ...entry, inProgress, fanOutRemaining };
        }
        return next;
      });

      if (fresh) {
        setJobs((prev) => prev.map((job) => fresh!.find((f) => f.name === job.name) ?? job));
      }
    },
    hasPending ? POLL_INTERVAL_MS : null,
  );

  if (!schedulerAvailable) {
    return <p className="text-body-sm text-muted-foreground">{t("schedulerUnavailable")}</p>;
  }

  return (
    <Card className="overflow-hidden px-3.5 tab:px-[1.125rem]">
      {jobs.map((job, i) => {
        const entry = pending[job.name];
        const isPending = Boolean(entry) && !entry?.timedOut;
        const timedOut = Boolean(entry?.timedOut);
        return (
          <div key={job.name} className={i > 0 ? "border-t border-line py-3.5" : "py-3.5"}>
            <div className="flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-body font-medium">{job.label}</div>
                {job.description && (
                  <div className="mt-0.5 text-body-sm text-muted-foreground">{job.description}</div>
                )}
              </div>
              <StatusBadge status={job.lastStatus} />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <code className="tabular rounded-pill bg-muted px-2.5 py-0.5 font-sans text-body-sm text-muted-foreground">
                {job.cron ?? "on-demand"}
              </code>
              <span aria-hidden className="text-body-sm text-muted-foreground">
                ·
              </span>
              <span aria-live="polite">
                {isPending ? (
                  <span className="text-body-sm font-medium text-foreground">
                    {entry?.fanOutRemaining
                      ? t("jobFanOutRemaining", { count: entry.fanOutRemaining })
                      : entry?.inProgress
                        ? t("jobInProgress")
                        : t("jobQueued")}
                  </span>
                ) : timedOut ? (
                  <span className="text-body-sm font-medium text-foreground">
                    {t("jobPollTimedOut")}
                  </span>
                ) : (
                  <span className="text-body-sm text-muted-foreground">
                    {formatRelative(job.lastRunAt)}
                  </span>
                )}
              </span>
              <span className="flex-1" />
              <TriggerButton
                name={job.name}
                supportsForce={job.supportsForce}
                currentLastRunAt={job.lastRunAt}
                onTriggered={(priorLastRunAt) => {
                  pollCounts.current[job.name] = 0;
                  setPending((prev) => ({
                    ...prev,
                    [job.name]: { priorLastRunAt },
                  }));
                }}
              />
            </div>
          </div>
        );
      })}
    </Card>
  );
}
