import type { Anomaly } from "@portfolio/core";

/**
 * Dismissal of portfolio-level anomalies. These point at no transaction, so what the user
 * dismissed is identified by its figure: the same gap stays hidden, a changed one is new
 * information and shows again. Dismissal is a display preference: anomalies are flagged,
 * never dropped, so the assistant's tools and the integrity checks still see them.
 */
export type ListedAnomaly = Anomaly & {
  /** Present on dismissable anomalies only; clients echo it back and never build it. */
  fingerprint?: string;
  dismissed?: true;
};

/**
 * What was dismissed, or null if the anomaly can't be. Built from the decimal strings the API
 * reports. The broker is part of it because a portfolio can be connected to several.
 */
export function anomalyFingerprint(a: Anomaly): string | null {
  const meta = a.meta ?? {};
  const broker = meta.broker ?? "";
  switch (a.code) {
    case "reconciliation_gap":
      return JSON.stringify([broker, meta.currency, meta.diff]);
    case "reconciliation_drift":
      return JSON.stringify([broker, meta.currency, meta.diff, meta.driftSincePrev]);
    case "position_gap":
      return JSON.stringify([broker, meta.isin, meta.diff]);
    default:
      return null;
  }
}

/** Attach fingerprints and mark what this portfolio's dismissals currently match. */
export function markDismissed(
  anomalies: Anomaly[],
  dismissals: { code: string; fingerprint: string }[],
): ListedAnomaly[] {
  const key = (code: string, fingerprint: string) => `${code}:${fingerprint}`;
  const dismissed = new Set(dismissals.map((d) => key(d.code, d.fingerprint)));
  return anomalies.map((a) => {
    const fingerprint = anomalyFingerprint(a);
    if (fingerprint === null) return a;
    return {
      ...a,
      fingerprint,
      ...(dismissed.has(key(a.code, fingerprint)) ? { dismissed: true as const } : {}),
    };
  });
}
