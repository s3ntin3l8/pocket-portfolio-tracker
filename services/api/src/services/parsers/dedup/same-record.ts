/**
 * "Same record" identity (#1388): the very same broker record, as opposed to two records
 * that merely look economically alike. The write path skips such a row through the
 * `(portfolioId, source, externalId)` unique index, so the user cannot override it.
 *
 * Shared by the advisory annotators and the confirm classifier so the two cannot drift.
 * Callers pass **confirmed** rows only.
 */
export function sameRecordKeys(
  confirmedRows: Array<{ source: string | null; externalId: string | null }>,
): Set<string> {
  return new Set(
    confirmedRows.filter((r) => r.externalId).map((r) => `${r.source}|${r.externalId}`),
  );
}

/** `source` is a `transactions.source` value, not a parser tag (see `parserToTxSource`). */
export function isSameRecord(
  keys: Set<string>,
  source: string,
  externalId: string | null | undefined,
): boolean {
  return !!externalId && keys.has(`${source}|${externalId}`);
}
