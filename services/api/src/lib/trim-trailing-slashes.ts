/** Linear-time replacement for `/\/+$/`, which backtracks quadratically on a long run of
 *  slashes followed by something else. */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
