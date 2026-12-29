/**
 * A provider's epoch timestamp as an ISO string, or `null` when it is missing, not a positive
 * number, or outside the range a `Date` can hold — the caller then falls back.
 */
export function epochToIso(value: unknown, msPerUnit: 1 | 1000): string | null {
  if (typeof value !== "number" || !(value > 0)) return null;
  const date = new Date(value * msPerUnit);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
