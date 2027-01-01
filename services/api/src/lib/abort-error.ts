/**
 * Whether an error is a fetch abort or timeout: `AbortSignal.timeout` rejects with a
 * `TimeoutError` DOMException and a caller abort rejects with `AbortError`.
 */
export function isAbortError(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}
