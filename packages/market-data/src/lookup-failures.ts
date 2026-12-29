/** How long a failed symbol lookup is remembered before the provider asks upstream again. */
export const LOOKUP_FAILURE_RETRY_MS = 15 * 60 * 1000;

/**
 * Short-lived memory of failed lookups. A failure says nothing about whether the instrument
 * exists, so it must not enter a provider's lifetime result cache — but re-asking on every
 * price refresh during an outage would cost one extra call per instrument.
 */
export class LookupFailures {
  private readonly failedAt = new Map<string, number>();

  isRecent(key: string): boolean {
    const at = this.failedAt.get(key);
    return at !== undefined && Date.now() - at < LOOKUP_FAILURE_RETRY_MS;
  }

  record(key: string): void {
    this.failedAt.set(key, Date.now());
  }
}
