/**
 * Shared sanity-gate thresholds for data-artifact guards across the core package.
 *
 * These guard daily/period moves that exceed plausible market behavior — when a
 * stale previousClose, missing corporate action, or upstream API unit mismatch
 * produces a return that no real instrument would have.  Without the guard, a
 * single bad price contaminates every portfolio-level metric that aggregates
 * it (totalDayChange, TWR, mover cards, drawdown).
 *
 * All values are absolute percentages (0–100), not decimals.  The thresholds
 * are tuned for diversified multi-holding books:
 *
 *   - SINGLE_DAY_MAX_PCT (50%):  Concentrated single-name books can see real
 *     >50% days (takeover gap, limit move, M&A close).  Callers serving
 *     single-stock portfolios should pass a per-caller override.
 *   - PERIOD_GAIN_MAX_PCT (200%): Monthly/yearly movers >3x are almost
 *     certainly a data artifact (stale price, missing split adjustment).
 *   - PERIOD_LOSS_MAX_PCT (90%):  A long-only equity cannot lose more than
 *     100%, so a >90% monthly/yearly loss is near-total wipeout and likely
 *     a unit-mismatch artifact (price → 0).
 *   - MAX_PRICE_CARRY_FORWARD_DAYS (10): a "latest price on or before date X"
 *     lookup that finds nothing within this window is treated as NO price,
 *     not a plausible last-known value — beyond ~2 trading weeks (covers
 *     ordinary weekends/holidays with room to spare) a price feed that has
 *     stopped updating for an instrument should exclude it from movers/
 *     concentration weighting rather than silently reporting a stale 0.00%
 *     move or an outdated weight.
 *   - FX_MAX_CARRY_FORWARD_DAYS (14): the live FX lookup (`getFxRates` in
 *     services/api) carries the latest cached rate forward when the provider
 *     can't serve today's — but only from within this window. A rate older
 *     than that counts as MISSING (the amount is excluded and the currency
 *     reported as `fxMissingCurrencies`), never presented as today's rate.
 *     Two weeks rides out holidays and a provider outage; beyond it a stale
 *     rate is a guess, not a conversion (audit B2).
 *   - DEAD_FEED_MISS_THRESHOLD (7): consecutive backfill attempts that return
 *     zero candles for an instrument before the nightly sweep stops treating
 *     it as "temporarily lagging" and starts treating it as a feed with
 *     nothing left to give. At one attempt per nightly sweep run, 7 misses is
 *     about a week — long enough to ride out a genuine provider outage, short
 *     enough that a truly dead symbol stops re-triggering a full-range
 *     provider fetch every single night. See services/api's backfill sweep
 *     and issue #737.
 *   - XIRR_MAX_RATE (50): money-weighted returns (XIRR) can mathematically
 *     converge on an astronomical rate when the cash-flow history contains a
 *     very small (near-zero) early contribution followed by a much larger
 *     terminal value — the solver is technically correct, but the result is
 *     never a number an end-user should see (a real portfolio returning
 *     >5000% annualized is essentially unheard of, and a smaller version of
 *     the same artifact — "one ETF up 800% in 2 months" — is more usefully
 *     reported as missing data than as a precise annualized rate). The cap
 *     is applied inside `xirr()` so every consumer of the all-time XIRR
 *     (`/insights` hero card, `/networth`, `/portfolios/:id/performance`)
 *     gets the same null result for absurd rates. See issue #756.
 *   - V_PAIR_TOLERANCE (0.01): how exactly two ADJACENT daily growths must cancel
 *     (`|g1 × g2 − 1| ≤ 0.01`) for the TWR chain to treat them as one single-day
 *     artifact and its rebound (`neutralizeVPairs`, twr.ts). SINGLE_DAY_MAX_PCT is
 *     asymmetric in effect: an artifact removing 33–50 % is under the cap and accepted,
 *     but the rebound that undoes it (+50 … +100 %) is over the cap and dropped, which
 *     leaves a permanent step in the index. A genuine pair of moves landing within 1 %
 *     of exactly cancelling, on consecutive days, with the second beyond the cap, is
 *     far likelier a bad snapshot than two real moves; 1 % is tight enough that real
 *     moves are not swallowed (a −40 % day followed days later by an unrelated +60 %
 *     is never paired — adjacency is required) yet absorbs the rounding between a
 *     cost-valued and a market-valued day.
 */

export const SINGLE_DAY_MAX_PCT = 50;
export const PERIOD_GAIN_MAX_PCT = 200;
export const PERIOD_LOSS_MAX_PCT = 90;
export const MAX_PRICE_CARRY_FORWARD_DAYS = 10;
export const FX_MAX_CARRY_FORWARD_DAYS = 14;
export const DEAD_FEED_MISS_THRESHOLD = 7;
export const XIRR_MAX_RATE = 50;
export const V_PAIR_TOLERANCE = 0.01;

/** Share remainder at or below which a disposal counts as a full exit (import rounding). */
export const DEFAULT_POSITION_DUST = "0.000001";

/**
 * Amount band for matching an announced dividend to a projected cadence payment
 * (`blendAnnouncedDividends`): an announced per-share amount within
 * `[1/RATIO, RATIO]` of the instrument's regular run-rate (median past per-share) is the regular payment and replaces
 * its slot; anything outside is a special (or a tiny stub) and is added on top.
 * Wide enough for a normal raise or cut, an interim/final split measured against a
 * 12-month average, and net-vs-gross withholding.
 */
export const SPECIAL_DIVIDEND_RATIO = 3;
