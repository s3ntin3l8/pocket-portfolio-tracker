export function toDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toMonthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

export const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY));
}

/**
 * Whole days between two YYYY-MM-DD date keys (b − a), signed, as UTC midnights. Unlike
 * {@link daysBetween} it takes date keys and does not clamp at 0.
 */
export function daysBetweenKeys(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / MS_PER_DAY,
  );
}
