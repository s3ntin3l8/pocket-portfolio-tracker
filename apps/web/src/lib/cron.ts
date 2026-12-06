import { CronExpressionParser } from "cron-parser";

/**
 * Cron times for the Admin jobs view, read with `cron-parser` (the parser pg-boss itself
 * schedules with) in UTC, the zone pg-boss runs schedules in (no `tz` is passed to
 * `boss.schedule`). A schedule that does not parse is `null`: callers treat it as unknown and
 * never guess a time from it.
 */

export interface Cron {
  expr: string;
}

const DAY = 24 * 3_600_000;

export function parseCron(expr: string | null | undefined): Cron | null {
  // Five fields, or six with seconds first: whatever pg-boss itself accepts (an env override
  // such as IBKR_SYNC_CRON may use either).
  if (!expr?.trim()) return null;
  try {
    CronExpressionParser.parse(expr, { tz: "UTC" });
    return { expr };
  } catch {
    return null;
  }
}

/** Every scheduled time in `[from, to]` (inclusive), in order. Capped at `limit` results. */
export function occurrences(cron: Cron, from: Date, to: Date, limit = 5000): Date[] {
  if (to < from) return [];
  const it = CronExpressionParser.parse(cron.expr, {
    tz: "UTC",
    // The iterator starts strictly after `currentDate`; one ms earlier keeps `from` itself.
    currentDate: new Date(from.getTime() - 1),
    endDate: to,
  });
  const out: Date[] = [];
  while (out.length < limit && it.hasNext()) out.push(it.next().toDate());
  return out;
}

/** The first scheduled time strictly after `after`. */
export function nextOccurrence(cron: Cron, after: Date): Date | null {
  const it = CronExpressionParser.parse(cron.expr, { tz: "UTC", currentDate: after });
  return it.hasNext() ? it.next().toDate() : null;
}

/** The smallest gap between consecutive runs over the next eight days (lane density). */
export function shortestInterval(cron: Cron, around: Date): number | null {
  const hits = occurrences(cron, around, new Date(around.getTime() + 8 * DAY), 400);
  let best: number | null = null;
  for (let i = 1; i < hits.length; i++) {
    const gap = hits[i]!.getTime() - hits[i - 1]!.getTime();
    if (best === null || gap < best) best = gap;
  }
  return best;
}

/** A plain-words reading of the common shapes; null for anything else (show the cron). */
export type CronWords =
  | { kind: "everyMinutes"; n: number }
  | { kind: "hourly" }
  | { kind: "everyHours"; n: number }
  | { kind: "daily" }
  | { kind: "twiceDaily" }
  | { kind: "weekly"; weekday: number };

export function describeCron(expr: string | null | undefined): CronWords | null {
  const parts = expr?.trim().split(/\s+/);
  if (!parts || parts.length !== 5) return null;
  const [min, hour, dom, month, dow] = parts as [string, string, string, string, string];
  const num = /^\d+$/;
  if (dom !== "*" || month !== "*") return null;
  const every = /^\*\/(\d+)$/;
  if (dow === "*") {
    if (every.test(min) && hour === "*")
      return { kind: "everyMinutes", n: Number(every.exec(min)![1]) };
    if (!num.test(min)) return null;
    if (hour === "*") return { kind: "hourly" };
    if (every.test(hour)) return { kind: "everyHours", n: Number(every.exec(hour)![1]) };
    if (num.test(hour)) return { kind: "daily" };
    if (/^\d+,\d+$/.test(hour)) return { kind: "twiceDaily" };
    return null;
  }
  if (num.test(min) && num.test(hour) && /^[0-7]$/.test(dow)) {
    return { kind: "weekly", weekday: Number(dow) % 7 };
  }
  return null;
}
