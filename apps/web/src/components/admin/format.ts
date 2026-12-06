"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AdminJob } from "@portfolio/api-client";
import { describeCron } from "@/lib/cron";
import { formatBytes } from "@/lib/utils";

/**
 * Admin times are server times: pg-boss runs every schedule in UTC, and the quota windows reset
 * at UTC midnight. They are formatted in UTC so the server render and the browser's hydration
 * agree, and so "16:05" means the same thing in the jobs table and on the timeline.
 */
const UTC = "UTC";
const DAY = 24 * 3_600_000;

function utcDay(d: Date) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export interface AdminFormat {
  locale: string;
  /** "16:05" (EN) / "16.05" (ID). */
  time: (d: Date) => string;
  /** "16:05", "tomorrow 03:00", "yesterday 22:00", or "Mon 7 Dec, 06:00". */
  when: (d: Date) => string;
  /** Whole days between `d` and now (for "‹ 7 d ago"). */
  daysAgo: (d: Date) => number;
  /** "2 Dec 2026" */
  date: (d: Date) => string;
  bytes: (n: number | null | undefined) => string;
  count: (n: number | null | undefined) => string;
  /** The plain words for a cron ("every 5 min", "Mondays"), or null. */
  schedule: (cron: string | null) => string | null;
  /** The job's translated name and description (the server sends English). */
  jobLabel: (job: Pick<AdminJob, "name" | "label">) => string;
  jobDescription: (job: Pick<AdminJob, "name" | "description">) => string;
}

export function useAdminFormat(now: Date): AdminFormat {
  const locale = useLocale();
  const t = useTranslations("AdminView");
  return React.useMemo(() => {
    const timeFmt = new Intl.DateTimeFormat(locale, {
      timeZone: UTC,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const dayFmt = new Intl.DateTimeFormat(locale, {
      timeZone: UTC,
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    const dateFmt = new Intl.DateTimeFormat(locale, {
      timeZone: UTC,
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const weekdayFmt = new Intl.DateTimeFormat(locale, { timeZone: UTC, weekday: "long" });
    const time = (d: Date) => timeFmt.format(d);
    const today = utcDay(now);
    const jobKey = (name: string) => `jobNames.${name}.label` as const;

    return {
      locale,
      time,
      when: (d) => {
        const diff = Math.round((utcDay(d) - today) / DAY);
        if (diff === 0) return time(d);
        if (diff === 1) return t("timeTomorrow", { time: time(d) });
        if (diff === -1) return t("timeYesterday", { time: time(d) });
        return `${dayFmt.format(d)}, ${time(d)}`;
      },
      daysAgo: (d) => Math.max(0, Math.round((today - utcDay(d)) / DAY)),
      date: (d) => dateFmt.format(d),
      bytes: (n) => (n == null ? "—" : formatBytes(n, locale)),
      count: (n) => (n == null ? "—" : n.toLocaleString(locale)),
      schedule: (cron) => {
        const w = describeCron(cron);
        if (!w) return null;
        switch (w.kind) {
          case "everyMinutes":
            return t("cronEveryMin", { n: w.n });
          case "hourly":
            return t("cronHourly");
          case "everyHours":
            return t("cronEveryHours", { n: w.n });
          case "daily":
            return t("cronDaily");
          case "twiceDaily":
            return t("cronTwiceDaily");
          case "weekly": {
            // 2026-12-06 is a Sunday (weekday 0); add the weekday to it.
            const day = weekdayFmt.format(new Date(Date.UTC(2026, 11, 6 + w.weekday)));
            return t("cronWeekly", { day });
          }
        }
      },
      jobLabel: (job) => (t.has(jobKey(job.name)) ? t(jobKey(job.name)) : job.label),
      jobDescription: (job) => {
        const key = `jobNames.${job.name}.description` as const;
        return t.has(key) ? t(key) : job.description;
      },
    };
  }, [locale, now, t]);
}
