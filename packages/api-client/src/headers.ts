/** Read the `x-fx-missing-currencies` header into a list of currency codes. */
export function fxMissingFromHeaders(headers: Headers | undefined): string[] {
  const raw = headers?.get("x-fx-missing-currencies");
  if (!raw) return [];
  return raw
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}
