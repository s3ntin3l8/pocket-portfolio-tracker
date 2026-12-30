// Market trading hours, evaluated in UTC. Used to skip pointless price refreshes
// when a market is closed. Public holidays and half-day sessions are not modelled.

import { CRYPTO_MARKET } from "@portfolio/market-data";

/** Mon–Fri (UTC) from `open` (inclusive) to `close` (exclusive), in minutes since 00:00 UTC. */
function inWeekdayWindow(now: Date, open: number, close: number): boolean {
  const day = now.getUTCDay(); // 0=Sun … 6=Sat
  if (day === 0 || day === 6) return false;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return minutes >= open && minutes < close;
}

/**
 * IDX regular session ≈ 09:00–16:00 WIB (UTC+7), Mon–Fri → 02:00–09:00 UTC.
 * (The midday break is ignored — refreshing through it is harmless.)
 */
export function isIdxOpen(now: Date): boolean {
  return inWeekdayWindow(now, 2 * 60, 9 * 60);
}

/**
 * Spot gold (XAU) trades ~24/5: Sunday 22:00 UTC through Friday 22:00 UTC.
 */
export function isGoldOpen(now: Date): boolean {
  const day = now.getUTCDay();
  const hour = now.getUTCHours();
  if (day === 6) return false; // Saturday
  if (day === 0 && hour < 22) return false; // Sunday before the open
  if (day === 5 && hour >= 22) return false; // Friday after the close
  return true;
}

// Each window is the union of the summer-time and winter-time session plus 30 minutes
// after the close (delayed quotes), so no daylight-saving logic is needed.
const US_WINDOW = [13 * 60 + 30, 21 * 60 + 30] as const;
const EUROPE_WINDOW = [7 * 60, 17 * 60] as const;

const SESSION_WINDOWS = new Map<string, readonly [open: number, close: number]>([
  ["US", US_WINDOW],
  ["TSX", US_WINDOW],
  ["XETRA", EUROPE_WINDOW],
  ["AMS", EUROPE_WINDOW],
  ["PAR", EUROPE_WINDOW],
  ["MIL", EUROPE_WINDOW],
  ["MCE", EUROPE_WINDOW],
  ["SWX", EUROPE_WINDOW],
  ["STU", [6 * 60, 21 * 60 + 30]],
  ["SGX", [1 * 60, 9 * 60 + 30]],
]);

/** Whether the given instrument market is currently trading. */
export function isMarketOpen(market: string, now: Date): boolean {
  if (market === "XAU") return isGoldOpen(now);
  if (market === "IDX") return isIdxOpen(now);
  if (market === CRYPTO_MARKET) return true;
  const window = SESSION_WINDOWS.get(market);
  if (window) return inWeekdayWindow(now, ...window);
  // Any other market (ANTAM, GALERI24, UBS, unknown codes): all day Mon–Fri (UTC),
  // closed on Saturday and Sunday.
  return inWeekdayWindow(now, 0, 24 * 60);
}
