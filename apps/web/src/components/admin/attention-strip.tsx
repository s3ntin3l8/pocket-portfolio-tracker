"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, Clock, KeyRound, Pause, ServerOff, TriangleAlert } from "lucide-react";
import type { AdminProvider, AdminUnmappedEventTypes } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { JobHealth } from "@/lib/admin-jobs-health";
import { cn } from "@/lib/utils";
import type { AdminFormat } from "./format";
import { JobRunButtons } from "./jobs";
import type { JobRuns } from "./use-job-runs";

function Item({
  icon,
  title,
  meta,
  action,
  className,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <li
      className={cn(
        "flex min-h-hit items-center gap-3 border-t border-line py-3 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:self-start [&>svg]:mt-0.5",
        className,
      )}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <div className="text-body font-semibold">{title}</div>
        {meta && <div className="mt-0.5 text-body-sm text-muted-foreground">{meta}</div>}
      </div>
      {action}
    </li>
  );
}

/** Up to three times as a list ("12:00 and 16:00"), then "+n". */
function listTimes(times: string[], locale: string) {
  const shown = times.slice(0, 3);
  const extra = times.length - shown.length;
  const text = new Intl.ListFormat(locale, { type: "conjunction" }).format(shown);
  return extra > 0 ? `${text} +${extra}` : text;
}

/**
 * What needs the admin, first thing under the pills (and first on the phone menu): failed and
 * late jobs (with Run now), unmapped Trade Republic event types per account (the debug JSON
 * behind a disclosure), paused market-data providers, and the scheduler or encryption being off.
 * Renders nothing when there is nothing: the jobs lead already says all is well.
 */
export function AttentionStrip({
  health,
  runs,
  fmt,
  schedulerAvailable,
  unmapped,
  providers,
  encryptionEnabled,
}: {
  health: JobHealth[] | null;
  runs: JobRuns | null;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
  unmapped: AdminUnmappedEventTypes[];
  providers: AdminProvider[];
  /** null when the providers could not be loaded (nothing to say about encryption then). */
  encryptionEnabled: boolean | null;
}) {
  const t = useTranslations("AdminView");
  const tu = useTranslations("unmappedTypes");
  const failed = health?.filter((h) => h.state === "failed") ?? [];
  const late = health?.filter((h) => h.state === "late") ?? [];
  const paused = providers.filter((p) => p.enabled && p.pausedUntil);
  const schedulerOff = health !== null && !schedulerAvailable;

  const items: React.ReactNode[] = [];
  if (schedulerOff) {
    items.push(
      <Item
        key="scheduler"
        icon={<ServerOff aria-hidden />}
        title={t("attentionSchedulerOff")}
        meta={t("attentionSchedulerOffMeta")}
      />,
    );
  }
  for (const h of failed) {
    items.push(
      <Item
        key={`failed-${h.job.name}`}
        icon={<TriangleAlert className="text-destructive" aria-hidden />}
        title={t("attentionFailed", { job: fmt.jobLabel(h.job) })}
        meta={t("attentionFailedMeta", {
          last: h.lastRun ? fmt.when(h.lastRun) : "—",
          next: h.next ? fmt.when(h.next) : "—",
        })}
        action={
          runs && (
            <JobRunButtons
              health={h}
              runs={runs}
              fmt={fmt}
              schedulerAvailable={schedulerAvailable}
              compact
            />
          )
        }
      />,
    );
  }
  for (const h of late) {
    items.push(
      <Item
        key={`late-${h.job.name}`}
        icon={<Clock className="text-destructive" aria-hidden />}
        title={t("attentionLate", { job: fmt.jobLabel(h.job) })}
        meta={t("attentionLateMeta", {
          missed: listTimes(h.missed.map(fmt.when), fmt.locale),
          last: h.lastRun ? fmt.when(h.lastRun) : "—",
        })}
        action={
          runs && (
            <JobRunButtons
              health={h}
              runs={runs}
              fmt={fmt}
              schedulerAvailable={schedulerAvailable}
              compact
            />
          )
        }
      />,
    );
  }
  for (const u of unmapped) {
    if (!u.types.length) continue;
    items.push(
      <li key={`unmapped-${u.userId}`} className="border-t border-line">
        <details className="group">
          <summary className="flex min-h-hit cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0 self-start text-destructive"
              aria-hidden
            />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold">
                {tu("title", { count: u.types.length })}
              </span>
              <span className="mt-0.5 block text-body-sm text-muted-foreground">
                {tu("owner", { email: u.email })}
              </span>
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <div className="grid gap-2 pb-3 pl-7">
            <p className="text-body-sm text-muted-foreground">{tu("ownerDescription")}</p>
            <ul className="grid gap-1.5 text-body-sm">
              {u.types.map((x) => (
                <li key={`${x.code}:${x.eventType ?? x.message}`}>
                  <span className="font-mono font-medium">{x.eventType ?? tu("unparseable")}</span>{" "}
                  <span className="text-muted-foreground">× {x.count}</span>
                  <details className="mt-0.5">
                    <summary className="min-h-hit cursor-pointer py-2 text-muted-foreground hover:text-foreground">
                      {tu("debug")}
                    </summary>
                    <pre className="overflow-x-auto rounded-tile bg-muted p-2 text-body-sm">
                      {JSON.stringify(
                        {
                          code: x.code,
                          message: x.message,
                          lastSeen: x.lastSeen,
                          sample: x.sample,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        </details>
      </li>,
    );
  }
  for (const p of paused) {
    const usage =
      p.usage?.used != null && p.usage.limit != null
        ? `${fmt.count(p.usage.used)} / ${fmt.count(p.usage.limit)}`
        : null;
    items.push(
      <Item
        key={`paused-${p.id}`}
        icon={<Pause aria-hidden />}
        title={t("attentionPaused", {
          provider: p.label,
          time: `${fmt.when(new Date(p.pausedUntil!))} UTC`,
        })}
        meta={usage ? t("attentionPausedMeta", { usage }) : t("attentionPausedMetaNoUsage")}
        action={
          <>
            <Button asChild variant="outline" size="sm" className="hidden tab:inline-flex">
              <a href="#market">{t("attentionOrder")}</a>
            </Button>
            <Button asChild variant="outline" size="sm" className="tab:hidden">
              <Link href="/admin/market">{t("attentionOrder")}</Link>
            </Button>
          </>
        }
      />,
    );
  }
  if (encryptionEnabled === false) {
    items.push(
      <Item
        key="encryption"
        icon={<KeyRound aria-hidden />}
        title={t("attentionEncryptionOff")}
        meta={t("attentionEncryptionOffMeta")}
      />,
    );
  }

  if (items.length === 0) return null;
  return (
    <BentoBox title={t("attentionTitle")}>
      {/* Two columns of items from 1200px, one below. */}
      <ul className="-mt-px grid gap-x-8 desk:grid-cols-2">{items}</ul>
    </BentoBox>
  );
}
