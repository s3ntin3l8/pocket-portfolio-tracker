import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import {
  users,
  apiTokens,
  accountHolders,
  portfolios,
  instruments,
  transactions,
  prices,
  lastPrices,
  fxRates,
  portfolioSnapshots,
  allocationTargets,
  corporateActions,
  benchmarkPrices,
  trConnections,
  ibkrConnections,
  screenshotImports,
  documents,
  loans,
  transactionSources,
} from "@portfolio/db";
import { cashFlow, toDateKey } from "@portfolio/core";
import type { MarketDataService } from "@portfolio/market-data";
import { PAT_PREFIX, hashToken, hashPassword } from "../plugins/auth.js";
import { normalizeEmail } from "../routes/auth.js";
import { ensureDb, getDb, closeDb } from "./client.js";
import { valuePortfolio } from "../services/valuation.js";
import { boundaryFlowsAt, fxAtFlowDates } from "../routes/transactions/shared/flows.js";

/**
 * A demo row's id, derived from the seed's own email and the row's name instead of a random
 * UUID, so the same demo always gets the same ids. The web orders depots and their owners by id
 * to assign depot codes (`apps/web/src/lib/holdings-map/depot-code.ts`): with random ids every
 * fresh demo coloured them differently, and the visual check saw that as a change. Shaped as a
 * version-4 UUID.
 */
function demoId(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join("\u0000")).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Rich demo dataset for the screenshot pipeline (see `visual/` at the repo root, and the plan doc `.claude/plans/can-we-make-some-distributed-seal.md`).
 * Distinct from `seed.ts` (a single near-empty admin user for a fresh dev DB) — this
 * seeds a full portfolio/transaction/price graph spanning every asset class so every
 * hero screen (dashboard, holdings, insights, reports, tax) renders real, non-empty
 * data. Idempotent: re-running deletes the demo user (cascades through every
 * FK-owned row) and rebuilds from scratch, so it's safe to run repeatedly against the
 * same throwaway PGlite dir.
 *
 * Writes the freshly-minted personal-access-token secret to `patOutPath` (never
 * hardcoded — avoids tripping detect-secrets and avoids a stale committed credential).
 * The screenshot driver reads it back to mint a forged Auth.js session cookie
 * (`Authorization: Bearer pt_…`) — see `apps/web/scripts/mint-session.mjs` for why
 * this bypasses Authentik without touching real auth code.
 *
 * Dates are relative to the run date (not hardcoded), so screenshots regenerated
 * later stay looking current rather than visibly stale.
 */

const SEED_EMAIL = normalizeEmail(process.env.SEED_DEMO_EMAIL || "demo@pocket.invalid");
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || "";
const DEMO_AUTH_SUB = SEED_PASSWORD ? `local|${SEED_EMAIL}` : "demo|pocket";

/** A fund with no ticker: its whole name is its symbol (see `seedDemo`). */
const LONG_SYMBOL_FUND = "Reksa Dana Pasar Uang Nusantara Likuid Syariah";

// --- date/number helpers --------------------------------------------------

function createDateHelpers(now: Date) {
  /** `n` days before `now`, at a fixed intraday hour so ordering is stable. */
  function daysAgo(n: number, hour = 10): Date {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - n);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /**
   * `monthsAgo` calendar months before `now`, with the day capped at 28 so shifting across
   * short months (e.g. February) never overflows or skips a month.
   */
  function monthsAgoDate(monthsAgo: number, hour = 10): Date {
    const d = new Date(now);
    const day = Math.min(d.getUTCDate(), 28);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - monthsAgo);
    d.setUTCDate(day);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /**
   * The 10th of the month `offsetMonths` from `now` — Indonesian retail floating-rate
   * bonds (SBR/ST) pay their monthly coupon on the 10th.
   */
  function couponDateTime(offsetMonths: number, hour = 9): Date {
    const d = new Date(now);
    // Pin the day to 1 before shifting the month: `setUTCMonth` on a 31st overflows into
    // the next month (Jan 31 → Mar 3), which would move the coupon date off the 10th.
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + offsetMonths);
    d.setUTCDate(10);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /** The same date as a `YYYY-MM-DD` key. */
  function couponDate(offsetMonths: number): string {
    return toDateKey(couponDateTime(offsetMonths));
  }

  return { daysAgo, monthsAgoDate, couponDateTime, couponDate };
}

const isoDate = toDateKey;

function dec(n: number, digits = 2): string {
  return n.toFixed(digits);
}

/** Deterministic pseudo-random in [0, 1), seeded by index — stable across runs for
 *  the same seed input so re-running produces the same-shaped (not identical-value,
 *  since dates shift) chart without a real RNG dependency. */
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Deterministic daily close series for a demo instrument, bridged in log space so the last
 * row (`end`) equals `previousClose` verbatim and the path stays smooth for sparklines.
 * `ytdTarget` is the approximate return from `start` to `end` (negative for losses).
 */
export function demoPriceSeries(args: {
  start: string;
  end: string;
  previousClose: string;
  ytdTarget: number;
  noise: number;
  seed: number;
}): { date: string; close: string }[] {
  const DAY_MS = 86_400_000;
  const startMs = Date.parse(`${args.start}T00:00:00.000Z`);
  const endMs = Date.parse(`${args.end}T00:00:00.000Z`);
  const days = Math.round((endMs - startMs) / DAY_MS);
  if (days < 0) return [];
  const endClose = Number(args.previousClose);
  if (days === 0 || endClose <= 0) {
    return [{ date: args.end, close: args.previousClose }];
  }
  const startLog = Math.log(endClose / (1 + args.ytdTarget));
  const endLog = Math.log(endClose);
  const cum: number[] = [0];
  for (let i = 1; i <= days; i++) {
    const shock = args.noise * (pseudoRandom(args.seed + i * 31) - 0.5);
    cum.push(cum[i - 1]! + Math.log(1 + shock));
  }
  const out: { date: string; close: string }[] = [];
  for (let i = 0; i <= days; i++) {
    const date = toDateKey(new Date(startMs + i * DAY_MS));
    if (i === days) {
      out.push({ date, close: args.previousClose });
      continue;
    }
    const f = i / days;
    const targetLog = startLog + (endLog - startLog) * f;
    const bridge = targetLog - cum[days]! * f;
    out.push({ date, close: dec(Math.exp(cum[i]! + bridge), 2) });
  }
  return out;
}

/**
 * The demo's shared daily market shock in [−0.5, 0.5), keyed by days before `NOW` like
 * the walks' noise (#1029). The seeded ^GSPC closes move with it, and every noisy
 * portfolio walk loads on it with {@link MARKET_LOADING}, so the Insights correlation
 * lands where a real equity portfolio against a broad index would, instead of the ≈0 of
 * two independent series. The offset keeps it clear of the walks' own seeds.
 */
function marketShock(daysAgoN: number): number {
  return pseudoRandom(daysAgoN + 50_000) - 0.5;
}

/**
 * Share of a walk's noise that is the market shock; the rest, `√(1 − β²)`, is the
 * walk's own, so the noise keeps its variance whatever β is.
 */
const MARKET_LOADING = 0.6;

/**
 * One portfolio's demo value path (#1020), daily from its first boundary flow to `today`:
 * `V_t = V_{t−1} · (1 + drift + noise(t)) + F_t`, where `F_t` is the day's net
 * contribution (the negated sum of that day's XIRR-convention `flows`) and `drift` is
 * solved by bisection so the final value equals `target` (the live valuation). Returns
 * one `{ date, value, flow }` per day; `flow` is `F_t`.
 *
 * Throws when no drift in a wide band reaches `target`, or when the path would dip below
 * zero (a withdrawal larger than the simulated balance) — a seed that can't be modelled
 * is a seed bug, not something to paper over.
 */
export function demoSnapshotWalk(args: {
  flows: { amount: number | string; date: Date }[];
  today: string;
  target: number;
  /** Daily return noise around the drift, keyed by days before `today`. */
  noise: (daysAgo: number) => number;
  label: string;
}): { date: string; value: number; flow: number }[] {
  const DAY_MS = 86_400_000;
  const byDay = new Map<string, number>();
  for (const f of args.flows) {
    const key = toDateKey(f.date);
    byDay.set(key, (byDay.get(key) ?? 0) - Number(f.amount));
  }
  if (byDay.size === 0) {
    throw new Error(`seed-demo: ${args.label} has no boundary flows to build a history from`);
  }
  const firstMs = Date.parse(`${[...byDay.keys()].sort()[0]}T00:00:00.000Z`);
  const days = Math.round((Date.parse(`${args.today}T00:00:00.000Z`) - firstMs) / DAY_MS);
  if (days < 0) {
    throw new Error(`seed-demo: ${args.label}'s first flow is after ${args.today}`);
  }
  const grid = Array.from({ length: days + 1 }, (_, i) => {
    const date = toDateKey(new Date(firstMs + i * DAY_MS));
    return { date, flow: byDay.get(date) ?? 0, noise: args.noise(days - i) };
  });
  const path = (annual: number) => {
    const drift = (1 + annual) ** (1 / 365) - 1;
    let value = 0;
    return grid.map(({ date, flow, noise }) => {
      value = value * (1 + drift + noise) + flow;
      return { date, value, flow };
    });
  };
  const endValue = (annual: number) => path(annual).at(-1)!.value;
  let lo = -0.9;
  let hi = 5;
  if (!(endValue(lo) <= args.target && args.target <= endValue(hi))) {
    throw new Error(`seed-demo: no drift takes ${args.label} to its live value ${args.target}`);
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (endValue(mid) < args.target) lo = mid;
    else hi = mid;
  }
  const out = path((lo + hi) / 2);
  const negative = out.find((p) => p.value < 0);
  if (negative) {
    throw new Error(`seed-demo: ${args.label}'s history dips below zero on ${negative.date}`);
  }
  return out;
}

/**
 * Real ^GSPC year-end closes (USD, price index), the demo benchmark's yearly anchors: each
 * seeded calendar year returns what the real index did (2021 +27%, 2022 −19%, 2023 +24%,
 * 2024 +23%, 2025 +16%) instead of whatever a year of pseudo-random shocks sums to.
 * Keyed by year; the anchor is that year's 31 December.
 */
export const DEMO_GSPC_YEAR_END_CLOSES: Readonly<Record<number, number>> = {
  2019: 3230.78,
  2020: 3756.07,
  2021: 4766.18,
  2022: 3839.5,
  2023: 4769.83,
  2024: 5881.63,
  2025: 6845.5,
};

/**
 * The demo benchmark's close today: about the real index's level (`close`) on a dated real
 * session (`asOf`, ISO; the 6 Oct 2026 close was 7,819). One record, so the level and its
 * date are edited together. Refresh it with the table above each January: the seed-demo
 * test fails once the newest year-end is more than a year (plus a month's grace) old, or
 * when the table has a year-end on or after `asOf`.
 */
export const DEMO_GSPC_TODAY: Readonly<{ asOf: string; close: number }> = {
  asOf: "2026-10-06",
  close: 7800,
};

/**
 * The demo's ^GSPC closes, one per calendar day from `start` through `today` (#1029):
 * the shared-shock daily noise, bridged so the path passes exactly through each pin —
 * every year-end close in `yearEnds` strictly inside the range, plus `todayClose` today.
 * The opening close is the year-end anchors' log-linear interpolation at `start`, so
 * the series opens on a plausible level whatever date the demo is seeded on.
 *
 * In log space, `L_t = N_t + B_t`: `N_t` is the cumulative log of `1 + noise`, and `B_t`
 * interpolates `log(pin) − N` linearly between consecutive pins. Within a segment that is
 * a constant extra daily drift, so the day-to-day noise (and the correlation it carries)
 * is untouched while each year ends on its anchor. Each point carries that day's `drift`
 * (the bridge's log increment, 0 on the first day): the market regime the portfolio
 * walks load on too, so a year the index fell is a weaker year for them as well.
 */
export function demoBenchmarkWalk(args: {
  start: string;
  today: string;
  yearEnds: Readonly<Record<number, number>>;
  todayClose: number;
  /** Daily return noise, keyed by days before `today`. */
  noise: (daysAgo: number) => number;
}): { date: string; close: number; drift: number }[] {
  const DAY_MS = 86_400_000;
  const startMs = Date.parse(`${args.start}T00:00:00.000Z`);
  const days = Math.round((Date.parse(`${args.today}T00:00:00.000Z`) - startMs) / DAY_MS);
  if (days < 1) throw new Error(`seed-demo: ^GSPC needs a start before ${args.today}`);
  const dayOf = (date: string) =>
    Math.round((Date.parse(`${date}T00:00:00.000Z`) - startMs) / DAY_MS);

  const anchors = Object.entries(args.yearEnds)
    .map(([year, close]) => ({ day: dayOf(`${year}-12-31`), logClose: Math.log(close) }))
    .sort((a, b) => a.day - b.day);
  if (anchors.length === 0) throw new Error("seed-demo: ^GSPC needs at least one year-end close");
  // Log-linear between the year-ends around `start`; the nearest one's level outside them.
  const before = anchors.filter((a) => a.day <= 0).at(-1);
  const after = anchors.find((a) => a.day > 0);
  const startLog =
    before && after
      ? before.logClose +
        ((after.logClose - before.logClose) * -before.day) / (after.day - before.day)
      : (before ?? after)!.logClose;
  const pins = [
    { day: 0, logClose: startLog },
    ...anchors.filter((a) => a.day > 0 && a.day < days),
    { day: days, logClose: Math.log(args.todayClose) },
  ];

  const cum: number[] = [0];
  for (let i = 1; i <= days; i++) cum.push(cum[i - 1]! + Math.log(1 + args.noise(days - i)));
  const out: { date: string; close: number; drift: number }[] = [];
  let seg = 0;
  let prevBridge = 0;
  for (let i = 0; i <= days; i++) {
    while (seg < pins.length - 2 && pins[seg + 1]!.day <= i) seg++;
    const a = pins[seg]!;
    const b = pins[seg + 1]!;
    const gapA = a.logClose - cum[a.day]!;
    const gapB = b.logClose - cum[b.day]!;
    const bridge = gapA + ((gapB - gapA) * (i - a.day)) / (b.day - a.day);
    out.push({
      date: toDateKey(new Date(startMs + i * DAY_MS)),
      close: Math.exp(cum[i]! + bridge),
      drift: i === 0 ? 0 : bridge - prevBridge,
    });
    prevBridge = bridge;
  }
  return out;
}

// --- seed ------------------------------------------------------------------

/**
 * The draft import the Import review scenes open (`/en/transactions/import/<id>`, see
 * `visual/scenes.json`): a Trade Republic CSV, unconfirmed, with one draft in each state the
 * review shows. Two drafts copy committed rows, so the live duplicate check reads one as
 * already imported (`csvRow`, same source) and one as an enrichment (`manualRow`). The rest
 * are new: a buy, a low-confidence buy, a sell, cash interest and an inbound transfer without
 * its cost basis; plus an event that needs mapping and a line the parser could not read.
 * Committed rows carry no ISIN, so the matching drafts are identified by name.
 */
async function seedDraftImport(
  db: ReturnType<typeof getDb>,
  userId: string,
  portfolioId: string,
  csvRow: typeof transactions.$inferInsert,
  manualRow: typeof transactions.$inferInsert,
  daysAgo: (n: number, hour?: number) => Date,
): Promise<void> {
  const vwce = { ticker: "VWCE", name: "Vanguard FTSE All-World UCITS ETF" };
  const copy = (row: typeof transactions.$inferInsert, confidence: number) => ({
    ...vwce,
    assetClass: "etf",
    action: row.type,
    quantity: row.quantity,
    unit: "shares",
    price: row.price,
    fees: "0",
    total: new Decimal(row.quantity!).times(row.price!).toFixed(2),
    currency: "EUR",
    executedAt: (row.executedAt as Date).toISOString(),
    confidence,
  });
  const draft = (
    days: number,
    d: {
      assetClass: string;
      action: string;
      ticker: string;
      isin?: string;
      wkn?: string;
      name: string;
      quantity: string;
      price: string;
      fees?: string;
      currency: string;
      confidence: number;
      attention?: string[];
    },
  ) => ({
    unit: d.assetClass === "cash" ? "currency" : "shares",
    fees: "0",
    ...d,
    // A transfer without its cost basis has no total yet.
    total: d.price === "0" ? null : new Decimal(d.quantity).times(d.price).toFixed(2),
    executedAt: daysAgo(days).toISOString(),
  });
  const drafts = [
    copy(csvRow, 0.99),
    copy(manualRow, 0.97),
    draft(12, {
      assetClass: "etf",
      action: "buy",
      ticker: "IWDA",
      isin: "IE00B4L5Y983",
      wkn: "A0RPWH",
      name: "iShares Core MSCI World UCITS ETF",
      quantity: "5",
      price: "88.40",
      fees: "1.00",
      currency: "EUR",
      confidence: 0.98,
    }),
    draft(20, {
      assetClass: "etf",
      action: "transfer_in",
      ticker: "IWDA",
      isin: "IE00B4L5Y983",
      wkn: "A0RPWH",
      name: "iShares Core MSCI World UCITS ETF",
      quantity: "2",
      price: "0",
      currency: "EUR",
      confidence: 0.92,
      attention: ["needs_cost_basis"],
    }),
    draft(9, {
      assetClass: "equity",
      action: "buy",
      ticker: "AAPL",
      isin: "US0378331005",
      wkn: "865985",
      name: "Apple Inc.",
      quantity: "2",
      price: "226.10",
      fees: "1.00",
      currency: "USD",
      confidence: 0.74,
    }),
    draft(6, {
      assetClass: "equity",
      action: "sell",
      ticker: "MSFT",
      isin: "US5949181045",
      wkn: "870747",
      name: "Microsoft Corporation",
      quantity: "1",
      price: "409.80",
      fees: "1.00",
      currency: "USD",
      confidence: 0.95,
    }),
    draft(14, {
      assetClass: "cash",
      action: "interest",
      ticker: "EUR",
      name: "Interest on cash",
      quantity: "1",
      price: "1.84",
      currency: "EUR",
      confidence: 0.88,
    }),
  ];
  const errors = [
    {
      message:
        "Unmapped event type: SSP_CORPORATE_ACTION_INSTRUMENT (no mapping yet, event kept for review)",
      severity: "attention",
      code: "unmapped_event_type",
      eventId: "demo-corporate-action",
      eventType: "SSP_CORPORATE_ACTION_INSTRUMENT",
      raw: {
        isin: "IE00BK5BQT80",
        name: "Vanguard FTSE All-World UCITS ETF",
        currency: "EUR",
        executedAt: daysAgo(25).toISOString(),
        shares: 1,
      },
    },
    {
      message: 'Line 41: "Account statement balance" could not be read',
      severity: "info",
      line: 41,
    },
  ];
  await db.insert(screenshotImports).values({
    id: demoId(SEED_EMAIL, "import", "tr-csv"),
    userId,
    portfolioId,
    parser: "tr-csv",
    parsedJson: { drafts, errors },
    status: "draft",
    createdAt: daysAgo(1),
  });
}

export async function seedDemo(patOutPath?: string, now = new Date()): Promise<void> {
  const { daysAgo, monthsAgoDate, couponDateTime, couponDate } = createDateHelpers(now);
  const db = getDb();

  // Idempotent re-seed: delete the demo user, which cascades (onDelete: "cascade")
  // through account_holders, portfolios, instruments-owned transaction rows,
  // api_tokens, etc. down to every row this script owns. Instruments are global
  // reference data (not user-owned) — cleaned up separately by symbol below so a
  // re-run doesn't violate the (market, symbol) unique index.
  // Delete by email to handle authSub changes (e.g. PAT mode → local auth mode).
  await db.delete(users).where(eq(users.email, SEED_EMAIL));

  const passwordHash = SEED_PASSWORD ? hashPassword(SEED_PASSWORD) : undefined;
  const [user] = await db
    .insert(users)
    .values({
      authSub: DEMO_AUTH_SUB,
      email: SEED_EMAIL,
      name: "Demo",
      passwordHash,
      // In local-password mode this is the documented alternative to
      // POST /auth/local/setup for bootstrapping a self-host (README, .env.example) —
      // it must produce an admin for the same reason that route does: GET
      // /auth/local/setup-status closes the bootstrap the moment ANY user row exists,
      // and only an existing admin can promote one via PATCH /admin/users/:id/admin.
      // A non-admin first user here would permanently lock the deployment out of
      // /admin/*. Not set in PAT/dev-bypass mode (no password) — that path already gets
      // isAdmin from NODE_ENV === "development" (plugins/auth.ts), not this column.
      isAdmin: Boolean(SEED_PASSWORD),
      // The demo user already owns a full dataset — without this, the first visit after
      // `make dev-setup` is bounced into the new-user onboarding wizard (the same
      // backfill rule the onboarding migration applies to users with real portfolios).
      // Real users are gated in apps/web's (app) layout: a resolved `me` with a null
      // `onboardingCompletedAt` redirects to /onboarding until /me's onboarding-complete
      // route (routes/me.ts) sets it. Seeding it here only exempts the demo user.
      onboardingCompletedAt: new Date(),
    })
    .returning();

  // pt_ + 43 url-safe chars (32 bytes) — same shape routes/me.ts mints for a real PAT.
  // When no output path is given AND the target is a PGlite dev database, use a
  // deterministic secret so the value can be hardcoded in the dev environment config
  // (DEV_AUTH_TOKEN in .env). A random secret is used for any real Postgres database
  // to prevent planting a known backdoor credential in a shared/staging environment.
  const isDevPglite = !patOutPath && process.env.DATABASE_URL?.startsWith("pglite://");
  const secret = isDevPglite
    ? `${PAT_PREFIX}dev-pat-for-local-development-only`
    : `${PAT_PREFIX}${randomBytes(32).toString("base64url")}`;
  await db.insert(apiTokens).values({
    userId: user.id,
    name: "screenshot-pipeline",
    scope: "write",
    tokenHash: hashToken(secret),
    tokenPrefix: secret.slice(0, 12),
  });

  // --- Account holders -----------------------------------------------------

  const [self, child] = await db
    .insert(accountHolders)
    .values(
      [
        {
          userId: user.id,
          // Deliberately generic/fictional — this name renders directly in captured
          // screenshots (e.g. the Tax screen's "{holder} — {year}" header), which land
          // in the README and the PWA manifest. Never a real name (CLAUDE.md: "No
          // personal/account-holder names… in public artifacts").
          name: "Sample Investor",
          type: "self",
          birthYear: now.getUTCFullYear() - 34,
          // German tax profile: FSA cap + effective KapSt+Soli rate — powers /tax.
          taxAllowanceAnnual: "1000",
          capitalGainsTaxRate: "0.26375",
          churchTax: false,
          taxResidence: "DE",
        },
        {
          userId: user.id,
          name: "Sample Child",
          type: "child",
          birthYear: now.getUTCFullYear() - 9,
        },
      ].map((holder, sortOrder) => ({ ...holder, sortOrder })),
    )
    .returning();
  // Stable ids (see demoId): re-keyed before anything references them.
  for (const holder of [self, child]) {
    const id = demoId(SEED_EMAIL, "account-holder", holder.name);
    await db.update(accountHolders).set({ id }).where(eq(accountHolders.id, holder.id));
    holder.id = id;
  }

  // --- Portfolios ------------------------------------------------------------

  const [
    idPortfolio,
    trPortfolio,
    goldPortfolio,
    mfPortfolio,
    cashPortfolio,
    ibkrPortfolio,
    kidPortfolio,
  ] = await db
    .insert(portfolios)
    .values(
      [
        {
          userId: user.id,
          name: "Stockbit — IDX Equities",
          baseCurrency: "IDR",
          accountHolderId: self.id,
          brokerage: "Stockbit",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "Trade Republic",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "Trade Republic",
          country: "DE",
          cashCounted: false,
          // Per-depot FSA allocation, within the holder's €1,000 cap above.
          taxAllowanceAnnual: "1000",
        },
        {
          userId: user.id,
          name: "Pegadaian Gold",
          baseCurrency: "IDR",
          accountHolderId: self.id,
          brokerage: "Pegadaian",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "Bibit Reksa Dana",
          baseCurrency: "IDR",
          accountHolderId: child.id,
          brokerage: "Bibit",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "DKB Tagesgeld",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "DKB",
          country: "DE",
          // Cash-inside boundary: a savings account, not a mixed checking account.
          cashCounted: true,
        },
        // The holdings map's busy depot: many US equities, so the map has a group of small cells.
        {
          userId: user.id,
          name: "Interactive Brokers",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "Interactive Brokers",
          country: "DE",
          cashCounted: false,
        },
        // The child's second depot (Germany), so grouping by person and the depot code have an
        // owner with depots in two countries, and the map has a small group in its own row.
        {
          userId: user.id,
          name: "Trade Republic Kinderdepot",
          baseCurrency: "EUR",
          accountHolderId: child.id,
          brokerage: "Trade Republic",
          country: "DE",
          cashCounted: false,
        },
      ].map((portfolio, i, all) => ({
        ...portfolio,
        // Position within the holder's depots (creation order in this list).
        sortOrder: all.slice(0, i).filter((o) => o.accountHolderId === portfolio.accountHolderId)
          .length,
      })),
    )
    .returning();
  // Stable ids (see demoId): re-keyed before anything references them.
  for (const p of [
    idPortfolio,
    trPortfolio,
    goldPortfolio,
    mfPortfolio,
    cashPortfolio,
    ibkrPortfolio,
    kidPortfolio,
  ]) {
    const id = demoId(SEED_EMAIL, "portfolio", p.name);
    await db.update(portfolios).set({ id }).where(eq(portfolios.id, p.id));
    p.id = id;
  }

  // An expired Trade Republic login bound to the TR depot, so Holdings shows the renew banner
  // (visual scene `holdings-tr-expired`). The credentials are placeholders: nothing decrypts
  // them in the demo, and the Renew button is never pressed.
  await db.insert(trConnections).values({
    userId: user.id,
    portfolioId: trPortfolio.id,
    phoneEnc: "demo-placeholder",
    pinEnc: "demo-placeholder",
    status: "expired",
    lastSyncAt: daysAgo(2),
  });

  // A working Interactive Brokers connection on the IBKR depot, so a connected broker card (its
  // ⋯ menu and the disconnect confirm, scene `accounts-depot-ibkr-disconnect`) has something to
  // show. Placeholder token and query id, no account id; the demo runs on PGlite, where the
  // scheduler (and so the daily Flex sync) is off, and Sync is never pressed.
  await db.insert(ibkrConnections).values({
    userId: user.id,
    portfolioId: ibkrPortfolio.id,
    tokenEnc: "demo-placeholder",
    queryId: "demo-placeholder",
    status: "connected",
    lastSyncAt: daysAgo(1),
    // One cash gap and one position gap (synthetic), so the reconciliation banner on Activity
    // and the "Needs attention" rows have something to render. NVDA carries an ISIN below so the
    // position gap resolves to its holding.
    lastReconciliation: {
      checkedAt: daysAgo(1).toISOString(),
      cash: [{ currency: "EUR", reported: "412.80", derived: "357.80", diff: "55.00" }],
      positions: [{ isin: "US67066G1040", reported: "10.4", derived: "9.4", diff: "1" }],
    },
  });

  // Annual tax reports in the inbox (Reports › Documents, the coverage grid): rows only, no
  // stored file, so the grid and list render but a download in the demo has nothing to serve.
  // Gaps on purpose: Interactive Brokers and Bibit have no 2025 report, and Pegadaian (gold)
  // has none at all. Fixed dates, so the page reads the same on every run.
  const DEMO_DOCS: [typeof trPortfolio, number, string, "pytr" | "upload", number, string][] = [
    [trPortfolio, 2022, "Steuerbericht_2022.pdf", "pytr", 166_012, "2023-02-04"],
    [trPortfolio, 2023, "Steuerbericht_2023.pdf", "pytr", 179_340, "2024-02-05"],
    [trPortfolio, 2024, "Steuerbericht_2024.pdf", "pytr", 192_118, "2025-02-06"],
    [trPortfolio, 2025, "Steuerbericht_2025.pdf", "pytr", 65_204, "2026-02-07"],
    [trPortfolio, 2025, "Depotauszug_31-12-2025.pdf", "pytr", 212_480, "2026-01-05"],
    [cashPortfolio, 2024, "Jahressteuerbescheinigung_2024.pdf", "upload", 89_310, "2025-03-12"],
    [cashPortfolio, 2025, "Jahressteuerbescheinigung_2025.pdf", "upload", 102_044, "2026-03-19"],
    [ibkrPortfolio, 2023, "ActivityStatement_2023.pdf", "upload", 113_552, "2024-03-08"],
    [ibkrPortfolio, 2024, "ActivityStatement_2024.pdf", "upload", 126_730, "2025-03-10"],
    [idPortfolio, 2025, "Bukti_potong_2025.pdf", "upload", 176_206, "2026-03-21"],
    [kidPortfolio, 2025, "Steuerbericht_2025.pdf", "pytr", 110_118, "2026-02-12"],
  ];
  await db.insert(documents).values(
    DEMO_DOCS.map(([p, taxYear, filename, source, sizeBytes, stored]) => ({
      id: demoId(SEED_EMAIL, "document", p.name, String(taxYear), filename),
      userId: user.id,
      portfolioId: p.id,
      storageKey: `demo/tax_report/${taxYear}/${filename}`,
      mimeType: "application/pdf",
      originalFilename: filename,
      sizeBytes,
      status: "retained",
      source,
      category: "tax_report",
      taxYear,
      storedAt: new Date(`${stored}T09:00:00Z`),
    })),
  );

  // --- Instruments (global reference data) ----------------------------------

  // The Interactive Brokers basket (holdings map, #1321): buy-only US equities with a spread of
  // gains, losses and day moves, so the map shows every gain and loss step. No sells and no
  // dividends, so no realized gain or income changes (the Tax page's harvest suggestions, which
  // read unrealized gains, do list these positions). Prices are invented.
  const US_BASKET = [
    // symbol, display name, price, previous close, buy price, quantity, bought days ago
    ["NVDA", "Nvidia", "211.35", "205.10", "183.60", "9.4", 400],
    ["AMZN", "Amazon", "219.40", "221.00", "205.60", "8.4", 520],
    ["GOOGL", "Alphabet", "182.10", "180.20", "143.20", "8.5", 700],
    ["META", "Meta Platforms", "598.30", "604.90", "509.60", "2.4", 450],
    ["ASML", "ASML Holding", "702.50", "690.00", "839.30", "1.9", 600],
    ["V", "Visa", "341.20", "339.80", "239.50", "2.8", 900],
    ["JPM", "JPMorgan Chase", "268.40", "270.90", "201.60", "3.2", 800],
    ["COST", "Costco", "951.00", "948.00", "670.40", "0.82", 1000],
    ["TSM", "Taiwan Semiconductor", "192.30", "186.40", "180.10", "4.1", 300],
    ["AMD", "Advanced Micro Devices", "152.40", "149.00", "145.40", "3.9", 350],
    ["NFLX", "Netflix", "1210.00", "1228.00", "1225.00", "0.47", 200],
    ["CRM", "Salesforce", "301.50", "302.10", "257.40", "1.8", 640],
    ["ADBE", "Adobe", "410.20", "406.60", "292.00", "0.93", 1100],
    ["PEP", "PepsiCo", "141.70", "142.40", "146.10", "2.4", 760],
    ["NKE", "Nike", "72.60", "73.90", "81.50", "3.7", 680],
    ["KO", "Coca-Cola", "70.10", "69.90", "66.90", "3.4", 820],
    ["DIS", "Walt Disney", "112.30", "111.00", "105.40", "1.85", 560],
    ["PYPL", "PayPal", "81.20", "82.90", "76.70", "2.5", 430],
    ["INTC", "Intel", "24.60", "23.90", "21.20", "6.2", 380],
    ["SHOP", "Shopify", "104.20", "101.80", "98.00", "8.1", 260],
  ] as const;

  // Clean up any prior demo run's instruments by symbol (they're not owned by the
  // demo user, so the cascading delete above doesn't touch them).
  const symbols = [
    ...US_BASKET.map(([symbol]) => symbol),
    "BBCA",
    "BBRI",
    "BYON",
    "GOTO",
    "TLKM",
    "ORI020",
    "ORI023",
    "GSRT",
    "SBR015T2",
    "PRIVBOND",
    "VWCE",
    "IWDA",
    "VFV",
    "AAPL",
    "MSFT",
    "XAUIDR",
    "RDSAHAM",
    LONG_SYMBOL_FUND,
    // The gold purchase plans' instruments (one per contract, as the import keys them).
    "G24:DEMO-0117",
    "G24:DEMO-0042",
  ];
  for (const symbol of symbols) {
    await db.delete(instruments).where(eq(instruments.symbol, symbol));
  }

  const [
    bbca,
    bbri,
    byon,
    goto_,
    tlkm,
    ori020,
    ori023,
    gsrt,
    sbr015t2,
    privBond,
    vwce,
    iwda,
    vfv,
    aapl,
    msft,
    xau,
    rdSaham,
    longFund,
  ] = await db
    .insert(instruments)
    .values([
      {
        symbol: "BBCA",
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "PT Bank Central Asia Tbk",
        displayName: "Bank Central Asia",
        sector: "Financials",
      },
      {
        symbol: "BBRI",
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "PT Bank Rakyat Indonesia Tbk",
        displayName: "Bank Rakyat Indonesia",
        sector: "Financials",
      },
      {
        symbol: "BYON",
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "PT Bank Neo Commerce Tbk",
        displayName: "Bank Neo Commerce",
        sector: "Financials",
      },
      {
        symbol: "GOTO",
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "PT GoTo Gojek Tokopedia Tbk",
        displayName: "GoTo Group",
        sector: "Technology",
      },
      {
        symbol: "TLKM",
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "PT Telkom Indonesia Tbk",
        displayName: "Telkom Indonesia",
        sector: "Communication Services",
      },
      {
        symbol: "ORI020",
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        name: "Obligasi Negara Ritel ORI020",
        displayName: "ORI020 Retail Bond",
        faceValue: "1000000",
        couponRate: "0.0615",
        couponSchedule: "monthly",
        maturityDate: isoDate(daysAgo(900)),
      },
      {
        symbol: "ORI023",
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        name: "Obligasi Negara Ritel ORI023",
        displayName: "ORI023 Retail Bond",
        faceValue: "1000000",
        couponRate: "0.0575",
        couponSchedule: "monthly",
        maturityDate: isoDate(daysAgo(-540)),
      },
      {
        symbol: "GSRT",
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        name: "Surat Berharga Negara GSRT",
        displayName: "Gov Savings Bond GSRT",
        faceValue: "1000000",
        couponRate: "0.065",
        couponSchedule: "semiannual",
        maturityDate: isoDate(daysAgo(500)),
      },
      {
        // A FLOATING-rate retail bond: the coupon rate resets every three months off
        // the BI reference rate while the payments stay monthly. `couponSchedule` is the
        // PAYMENT frequency, `couponRateSchedule` the RATE schedule — two independent
        // axes. The announced effective rates below already bake in
        // `max(reference + spread, floor)`; `floorRate` covers a period whose rate has
        // not been announced yet.
        symbol: "SBR015T2",
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        name: "Surat Berharga Negara SBR015T2",
        displayName: "SBR015T2 Savings Bond",
        faceValue: "1000000",
        couponSchedule: "monthly",
        maturityDate: couponDate(24),
        couponRateSchedule: {
          floorRate: "0.0675",
          periods: [
            { from: couponDate(-3), to: couponDate(0), rate: "0.0675" },
            { from: couponDate(0), to: couponDate(3), rate: "0.07" },
            { from: couponDate(3), rate: "0.0725" },
          ],
        },
      },
      {
        // An unlisted bond with no faceValue, manualPrice, lastPrices or prices row, so
        // valuation falls back to cost basis and the holdings map shows a hatched "at cost" cell.
        symbol: "PRIVBOND",
        market: "XETRA",
        assetClass: "bond",
        unit: "units",
        currency: "EUR",
        name: "Private Corporate Note 2029",
        displayName: "Private Note 2029",
      },
      {
        symbol: "VWCE",
        market: "XETRA",
        assetClass: "etf",
        unit: "shares",
        currency: "EUR",
        name: "Vanguard FTSE All-World UCITS ETF",
        displayName: "Vanguard FTSE All-World",
        partialExemptionRate: "0.30",
      },
      {
        symbol: "IWDA",
        market: "XETRA",
        assetClass: "etf",
        unit: "shares",
        currency: "EUR",
        name: "iShares Core MSCI World UCITS ETF",
        displayName: "iShares Core MSCI World",
        partialExemptionRate: "0.30",
      },
      {
        symbol: "VFV",
        market: "TSX",
        assetClass: "etf",
        unit: "shares",
        currency: "CAD",
        name: "Vanguard S&P 500 Index ETF",
        displayName: "Vanguard S&P 500",
        partialExemptionRate: "0.30",
      },
      {
        symbol: "AAPL",
        market: "US",
        assetClass: "equity",
        unit: "shares",
        currency: "USD",
        name: "Apple Inc.",
        displayName: "Apple",
        sector: "Technology",
      },
      {
        symbol: "MSFT",
        market: "US",
        // The ISIN is what names a dividend's source country (`incomeSourceCountry`), so the
        // Tax page can list its withholding under US.
        isin: "US5949181045",
        assetClass: "equity",
        unit: "shares",
        currency: "USD",
        name: "Microsoft Corporation",
        displayName: "Microsoft",
        sector: "Technology",
      },
      {
        symbol: "XAUIDR",
        market: "XAU",
        assetClass: "gold",
        unit: "grams",
        currency: "IDR",
        name: "Emas Antam",
        displayName: "Gold (Antam)",
      },
      {
        symbol: "RDSAHAM",
        market: "IDX",
        assetClass: "mutual_fund",
        unit: "units",
        currency: "IDR",
        name: "Reksa Dana Saham Nusantara",
        displayName: "Reksa Dana Saham Nusantara",
      },
      {
        // A fund with no ticker or ISIN, stored under its full name as the symbol (as an
        // import does), so Activity has a row whose symbol does not fit a phone (#1575).
        symbol: LONG_SYMBOL_FUND,
        market: "IDX",
        assetClass: "mutual_fund",
        unit: "units",
        currency: "IDR",
        name: LONG_SYMBOL_FUND,
        displayName: LONG_SYMBOL_FUND,
      },
    ])
    .returning();
  const basket = await db
    .insert(instruments)
    .values(
      US_BASKET.map(([symbol, displayName]) => ({
        symbol,
        market: "US",
        // Only NVDA: the demo's IBKR position gap names it (see `lastReconciliation` above).
        isin: symbol === "NVDA" ? "US67066G1040" : null,
        assetClass: "equity" as const,
        unit: "shares" as const,
        currency: "USD",
        name: displayName,
        displayName,
        sector: "Technology",
      })),
    )
    .returning();

  // --- Transactions ------------------------------------------------------------
  //
  // Spans buy/sell/dividend/coupon/interest/savings_plan/deposit/withdrawal/
  // transfer_in/transfer_out/bonus_cash/fee/tax/adjustment — every major type
  // the UI renders except `split` (which is modeled via `corporate_actions`
  // rows below — a `split` transaction is a no-op in the engine and was removed).
  // Data ranges from ~2020 to present (~2200 days) so Reports, Insights, and
  // Tax screens have multi-year history to show.

  const txRows: (typeof transactions.$inferInsert)[] = [];

  // =========================================================================
  // Stockbit — IDX Equities (IDR)
  // =========================================================================

  // --- BBCA (Bank Central Asia) — long-term hold with dividend income ---
  txRows.push(
    // 2020: Initial position
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "500",
      price: "6200",
      fees: "6200",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    // 2021: Add to position
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "300",
      price: "7800",
      fees: "4680",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    // 2021: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "150000",
      perShare: "300",
      shares: "500",
      currency: "IDR",
      executedAt: daysAgo(1700),
    },
    // 2022: Add more
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "200",
      price: "8500",
      fees: "3400",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    // 2022: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "240000",
      perShare: "300",
      shares: "800",
      currency: "IDR",
      executedAt: daysAgo(1400),
    },
    // 2023: Add
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "300",
      price: "9200",
      fees: "5520",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    // 2023: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "300000",
      perShare: "300",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "330000",
      perShare: "330",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2025: Partial sell
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "sell",
      quantity: "200",
      price: "10500",
      fees: "4200",
      currency: "IDR",
      executedAt: daysAgo(400),
    },
    // 2025: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "264000",
      perShare: "330",
      shares: "800",
      currency: "IDR",
      executedAt: daysAgo(160),
    },
  );

  // --- BBRI (Bank Rakyat Indonesia) — transfer in, dividends, partial transfer out ---
  txRows.push(
    // 2021: Transferred in from another depot
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "transfer_in",
      quantity: "1000",
      price: "4200",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    // 2022: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "165000",
      perShare: "165",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1400),
    },
    // 2023: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "185000",
      perShare: "185",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    // 2023: Transfer out to Trade Republic
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "transfer_out",
      quantity: "400",
      price: "4200",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1000),
    },
    // 2024: Dividend (on remaining 600 shares)
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "111000",
      perShare: "185",
      shares: "600",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2025: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "120000",
      perShare: "200",
      shares: "600",
      currency: "IDR",
      executedAt: daysAgo(160),
    },
  );

  // --- BYON (Bank Neo Commerce) — growth story, bonus cash, sell at loss ---
  // Dated by calendar months so the 3-buy heuristic keeps a steady 12-month cadence and
  // stays active (12 <= 18 months since last buy) on every day of the year, while BBCA
  // remains stopped in the same depot.
  txRows.push(
    // 2022: Initial buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "2000",
      price: "1850",
      fees: "7400",
      currency: "IDR",
      executedAt: monthsAgoDate(48),
    },
    // 2022: Broker promo bonus
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "bonus_cash",
      quantity: "0",
      price: "50000",
      currency: "IDR",
      executedAt: daysAgo(1480),
    },
    // 2023: Add more
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "1500",
      price: "1200",
      fees: "3600",
      currency: "IDR",
      executedAt: monthsAgoDate(36),
    },
    // 2024: Sell half at a loss
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "sell",
      quantity: "1750",
      price: "950",
      fees: "3325",
      currency: "IDR",
      executedAt: daysAgo(800),
    },
    // Buy the dip
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "3000",
      price: "1100",
      fees: "6600",
      currency: "IDR",
      executedAt: monthsAgoDate(12),
    },
  );

  // --- GOTO (GoTo Group) — IPO buy, quick sell ---
  txRows.push(
    // 2022: IPO buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "buy",
      quantity: "5000",
      price: "316",
      fees: "3160",
      currency: "IDR",
      executedAt: daysAgo(1550),
    },
    // 2022: Transaction fee
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "fee",
      quantity: "0",
      price: "2500",
      currency: "IDR",
      executedAt: daysAgo(1540),
    },
    // 2023: Sell at a loss
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "sell",
      quantity: "5000",
      price: "185",
      fees: "1850",
      currency: "IDR",
      executedAt: daysAgo(1200),
    },
  );

  // --- TLKM (Telkom Indonesia) ---
  txRows.push(
    // 2020: Buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "buy",
      quantity: "400",
      price: "3400",
      fees: "5440",
      currency: "IDR",
      executedAt: daysAgo(2000),
    },
    // 2021: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "dividend",
      quantity: "0",
      price: "128000",
      perShare: "320",
      shares: "400",
      currency: "IDR",
      executedAt: daysAgo(1700),
    },
    // 2023: Sell
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "sell",
      quantity: "400",
      price: "3900",
      fees: "6240",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
  );

  // --- ORI020 (Retail Bond 2020) — bought at issuance, coupons, matured ---
  txRows.push(
    // 2020: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "buy",
      quantity: "80",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    // 2021: Monthly coupons — 80 units × 1,000,000 × 6.15% / 12 = 410,000 IDR each
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1770),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1740),
    },
    // 2024: Bond matured (maturityDate daysAgo(900)) — principal redeemed at face
    // a few days after the maturity exDate, so the sell post-dates the maturity.
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "sell",
      quantity: "80",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(895),
    },
  );

  // --- ORI023 (Retail Bond 2023) ---
  txRows.push(
    // 2023: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "buy",
      quantity: "50",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    // 2023-2025: Monthly coupons (4 shown)
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(400),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(80),
    },
  );

  // --- GSRT (Gov Savings Bond) — 2-year term, semi-annual coupons ---
  txRows.push(
    // 2022: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "buy",
      quantity: "30",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    // Semi-annual coupons — 30 units × 1,000,000 × 6.5% / 2 = 975,000 IDR each
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(1350),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(1150),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(950),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(750),
    },
    // 2024: Maturity (principal returned via implicit redemption)
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "sell",
      quantity: "30",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(550),
    },
  );

  // --- SBR015T2 (Savings Bond, FLOATING rate) — still running ---
  txRows.push(
    // Bought at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "buy",
      quantity: "10",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: couponDateTime(-4),
    },
    // Monthly coupons at the rate of the period they fall in:
    // 10 units × 1,000,000 × 6.75% / 12 = 562,500 IDR each (the first announced
    // period's rate — the one the schedule has applied since the reset before it).
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "coupon",
      quantity: "0",
      price: "562500",
      currency: "IDR",
      executedAt: couponDateTime(-2),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "coupon",
      quantity: "0",
      price: "562500",
      currency: "IDR",
      executedAt: couponDateTime(-1),
    },
  );

  // =========================================================================
  // Trade Republic (EUR) — VWCE Sparplan + manual ETF/US-equity buys.
  // =========================================================================

  // --- Unpriced bond (valued at cost) in Trade Republic ---
  // No faceValue, manualPrice, lastPrices or prices row: exercises the cost-basis fallback
  // and renders one hatched "at cost" cell on the holdings map.
  txRows.push({
    portfolioId: trPortfolio.id,
    instrumentId: privBond.id,
    type: "buy",
    quantity: "1",
    price: "1500.00",
    fees: "0",
    currency: "EUR",
    executedAt: daysAgo(400),
  });

  // --- VWCE (Vanguard FTSE All-World) — 48-month Sparplan (2021-2025) ---
  for (let i = 0; i < 48; i++) {
    const monthsAgo = 48 - i;
    txRows.push({
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "savings_plan",
      quantity: dec(0.7 + pseudoRandom(i) * 0.5, 4),
      price: dec(85 + pseudoRandom(i * 7) * 30, 2),
      fees: "0",
      currency: "EUR",
      executedAt: monthsAgoDate(monthsAgo),
      savingsPlanId: "vwce-sparplan",
    });
  }
  // VWCE dividends — `shares` reflects position at the dividend date, not the
  // final ~45.6 total. (Strictly, VWCE is accumulating and wouldn't pay these in
  // reality; we keep the rows for screenshot coverage of the dividend UI.)
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "0.85",
      perShare: "0.85",
      shares: "1",
      currency: "EUR",
      executedAt: daysAgo(1400),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "12.88",
      perShare: "0.92",
      shares: "14",
      currency: "EUR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "25.50",
      perShare: "1.02",
      shares: "25",
      currency: "EUR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "40.70",
      perShare: "1.30",
      shares: "37",
      currency: "EUR",
      executedAt: daysAgo(350),
      // German tax withheld, itemised on its source below (WITHHELD_SOURCES): the Tax page's
      // "Tax withheld by kind" drill-down (scene `tax-withheld`). `price` stays the net paid; gross 1.30 × 37 = 48.10.
      id: demoId(SEED_EMAIL, "transaction", "vwce-dividend-withheld"),
      tax: "7.40",
    },
  );

  // --- IWDA (iShares MSCI World) ---
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "buy",
      quantity: "12",
      price: "62.40",
      fees: "1.00",
      currency: "EUR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "buy",
      quantity: "8",
      price: "78.40",
      fees: "1.00",
      currency: "EUR",
      executedAt: daysAgo(1200),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "dividend",
      quantity: "0",
      price: "6.00",
      perShare: "0.30",
      shares: "20",
      currency: "EUR",
      executedAt: daysAgo(1050),
    },
    // 2025: Vorabpauschale advance lump-sum fund tax (German-only, fires
    // annually on accumulating ETFs). `kind: "vorabpauschale"` is what the
    // trade-log uses to net it against future realized gains.
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "tax",
      kind: "vorabpauschale",
      quantity: "0",
      price: "0",
      vorabBase: "2.45",
      currency: "EUR",
      executedAt: daysAgo(580),
    },
  );

  // --- VFV (Vanguard S&P 500, CAD) ---
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "buy",
      quantity: "20",
      price: "115.30",
      fees: "1.50",
      currency: "CAD",
      executedAt: daysAgo(1100),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "fee",
      quantity: "0",
      price: "2.50",
      currency: "CAD",
      executedAt: daysAgo(1090),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "dividend",
      quantity: "0",
      price: "7.20",
      perShare: "0.36",
      shares: "20",
      currency: "CAD",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "dividend",
      quantity: "0",
      price: "8.40",
      perShare: "0.49",
      shares: "20",
      currency: "CAD",
      executedAt: daysAgo(350),
      // Tax withheld with no breakdown (no source document): "not itemised" on the Tax page.
      tax: "1.40",
    },
  );

  // --- AAPL (Apple) — buy, 4:1 split, more buys, sell, dividends ---
  txRows.push(
    // 2020: Initial buy
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "buy",
      quantity: "5",
      price: "80.50",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(2000),
    },
    // 2020: 4-for-1 stock split — applied via corporate_actions row below
    // (engine reads splits from the corporate_actions table, not transactions;
    // a `split` transaction row is a no-op and breaks the position's qty math).
    // Now holding 20 shares (5 × 4)
    // 2021: Dividend (0.22 × 20 = 4.40)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "4.40",
      perShare: "0.22",
      shares: "20",
      currency: "USD",
      executedAt: daysAgo(1700),
    },
    // 2022: Buy more
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "buy",
      quantity: "10",
      price: "150.20",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1500),
    },
    // 2022: Dividend (0.22 × 30 = 6.60)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "6.60",
      perShare: "0.22",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(1400),
    },
    // 2023: Dividend (0.24 × 30 = 7.20)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "7.20",
      perShare: "0.24",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend (0.25 × 30 = 7.50)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "7.50",
      perShare: "0.25",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(700),
    },
    // 2025: Sell some
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "sell",
      quantity: "15",
      price: "221.30",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(400),
    },
    // 2025: Dividend (on remaining 15)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "4.20",
      perShare: "0.28",
      shares: "15",
      currency: "USD",
      executedAt: daysAgo(160),
    },
  );

  // --- MSFT (Microsoft) ---
  txRows.push(
    // 2021: Buy
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "buy",
      quantity: "5",
      price: "240.80",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1800),
    },
    // 2022: Dividend (0.62 × 5 = 3.10)
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "3.10",
      perShare: "0.62",
      shares: "5",
      currency: "USD",
      executedAt: daysAgo(1400),
    },
    // 2023: Buy more
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "buy",
      quantity: "8",
      price: "280.50",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1100),
    },
    // 2023: Dividend
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "8.06",
      perShare: "0.62",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend (position 13: 5 buy @1800 + 8 buy @1100, no sells)
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "9.75",
      perShare: "0.75",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(700),
    },
    // US dividend with US withholding (Quellensteuer) and the German tax on top, itemised on
    // its source below (WITHHELD_SOURCES): the Tax page's "Foreign tax by country" (US, by the
    // ISIN) and its drill-down (scene `tax-country`). Same day as the two taxed TR rows above,
    // so all three always fall in one tax year. Gross 0.83 × 13 = 10.79; `price` is the net.
    {
      id: demoId(SEED_EMAIL, "transaction", "msft-dividend-withheld"),
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "8.03",
      tax: "2.76",
      perShare: "0.83",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(350),
    },
    // 2025: Dividend
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "10.40",
      perShare: "0.80",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(160),
    },
  );

  // =========================================================================
  // Pegadaian Gold (IDR) — long-term accumulation, one partial sell.
  // =========================================================================
  txRows.push(
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "5",
      price: "850000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "950000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "15",
      price: "1050000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "1150000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "1250000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2024: Partial sell (take some profit)
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "sell",
      quantity: "15",
      price: "1350000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(500),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "5",
      price: "1400000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(300),
    },
  );

  // =========================================================================
  // Pegadaian Gold — two Galeri 24 purchase plans (cicilan, docs/loans.md), written as the
  // contract import writes them (`writeGoldContracts`: the buy, the drawdown and the admin fee,
  // each contract on its own instrument) plus the installments the daily job books
  // (`bookDueInstallments`), so the Gold report has a plan card and a paid-off row (scenes
  // `reports-gold-plan*`). The open plan: 12 months, installments 1, 2 and 4 booked, 3 skipped,
  // 5 due after `NOW`. The paid-off plan: 24 months, 10 installments, then the rest of the
  // principal in one early payoff two weeks after the 10th. Both instruments take the depot's
  // Antam buyback price, so the report keeps one shared price per gram.
  //
  // The schedule hangs off an anchor ten days before `NOW` with its day capped at 28, so adding
  // months never overflows into the next one (Jan 31 + 1 month) and the anchor month's
  // installment is always past while the next one is always ahead.
  //
  // Known gap (#1459): the boundary walk counts each plan's full purchase as contribution and
  // ignores the loan legs, while net worth subtracts what is still owed, so the gold depot's
  // XIRR and "vs net contributed" gain read low while a plan is open. Pre-existing core
  // behaviour that these plans make visible, not something the seed adds.
  // =========================================================================
  const GOLD_PLAN_PRICE = { price: "1520000", previousClose: "1510000" };
  const planAnchor = daysAgo(10, 0);
  planAnchor.setUTCDate(Math.min(planAnchor.getUTCDate(), 28));
  const planMonth = (offset: number): Date => {
    const d = new Date(planAnchor);
    d.setUTCMonth(d.getUTCMonth() + offset);
    return d;
  };
  const GOLD_PLANS = [
    {
      contractNo: "DEMO-0117",
      goldName: "Emas Antam 10 gr",
      grams: "10",
      purchasePrice: "15000000",
      downPayment: "3000000",
      adminFee: "50000",
      principal: "12000000",
      tenorMonths: 12,
      pokok: "1000000",
      sewaModal: "120000",
      startOffset: -4,
      booked: [1, 2, 4],
      skipped: [3],
      payoffAfter: null,
    },
    {
      contractNo: "DEMO-0042",
      goldName: "Emas Antam 5 gr",
      grams: "5",
      purchasePrice: "7000000",
      downPayment: "1000000",
      adminFee: "25000",
      principal: "6000000",
      tenorMonths: 24,
      pokok: "250000",
      sewaModal: "60000",
      startOffset: -20,
      booked: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      skipped: [],
      payoffAfter: 10,
    },
  ] as const;
  const goldPlanInsts: { id: string; symbol: string; assetClass: string; currency: string }[] = [];
  for (const plan of GOLD_PLANS) {
    const [inst] = await db
      .insert(instruments)
      .values({
        symbol: `G24:${plan.contractNo}`,
        market: "ANTAM",
        assetClass: "gold",
        unit: "grams",
        currency: "IDR",
        name: plan.goldName,
      })
      .returning();
    goldPlanInsts.push(inst!);
    await db.insert(lastPrices).values({
      instrumentId: inst!.id,
      ...GOLD_PLAN_PRICE,
      currency: "IDR",
      asOf: now,
    });

    const start = planMonth(plan.startOffset);
    const principal = new Decimal(plan.principal);
    const schedule = Array.from({ length: plan.tenorMonths }, (_, i) => {
      const n = i + 1;
      return {
        n,
        dueDate: toDateKey(planMonth(plan.startOffset + n)),
        pokok: plan.pokok,
        sewaModal: plan.sewaModal,
        angsuran: new Decimal(plan.pokok).add(plan.sewaModal).toFixed(0),
        sisaPokok: principal.sub(new Decimal(plan.pokok).mul(n)).toFixed(0),
        ...((plan.skipped as readonly number[]).includes(n) ? { skipped: true } : {}),
      };
    });
    const payoffDate =
      plan.payoffAfter === null
        ? null
        : new Date(planMonth(plan.startOffset + plan.payoffAfter).getTime() + 14 * 86_400_000);
    const loanId = demoId(SEED_EMAIL, "loan", plan.contractNo);
    await db.insert(loans).values({
      id: loanId,
      portfolioId: goldPortfolio.id,
      instrumentId: inst!.id,
      contractNo: plan.contractNo,
      provider: "GALERI24",
      purchasePrice: plan.purchasePrice,
      downPayment: plan.downPayment,
      adminFee: plan.adminFee,
      principal: plan.principal,
      marginTotal: new Decimal(plan.sewaModal).mul(plan.tenorMonths).toFixed(0),
      tenorMonths: plan.tenorMonths,
      monthlyInstallment: schedule[0]!.angsuran,
      startDate: toDateKey(start),
      schedule,
      closedAt: payoffDate ? toDateKey(payoffDate) : null,
      currency: "IDR",
    });

    const leg = {
      portfolioId: goldPortfolio.id,
      quantity: "0",
      fees: "0",
      currency: "IDR",
      source: "pdf" as const,
      loanId,
    };
    txRows.push(
      {
        ...leg,
        instrumentId: inst!.id,
        type: "buy",
        quantity: plan.grams,
        price: new Decimal(plan.purchasePrice).div(plan.grams).toFixed(2),
        executedAt: start,
      },
      {
        ...leg,
        instrumentId: null,
        type: "loan_drawdown",
        price: plan.principal,
        executedAt: start,
      },
      { ...leg, instrumentId: null, type: "fee", price: plan.adminFee, executedAt: start },
      ...plan.booked.map((n) => ({
        ...leg,
        instrumentId: null,
        type: "loan_repayment" as const,
        price: plan.pokok,
        fees: plan.sewaModal,
        executedAt: new Date(`${schedule[n - 1]!.dueDate}T00:00:00.000Z`),
        installmentN: n,
        externalId: `loan:${loanId}:inst:${n}`,
      })),
    );
    if (payoffDate) {
      // What `payoffLoan` books: the principal still owed, no installment number.
      const owed = principal.sub(new Decimal(plan.pokok).mul(plan.booked.length));
      txRows.push({
        ...leg,
        instrumentId: null,
        type: "loan_repayment",
        price: owed.toFixed(0),
        executedAt: new Date(`${toDateKey(payoffDate)}T00:00:00.000Z`),
        externalId: `loan:${loanId}:payoff`,
      });
    }
  }

  // =========================================================================
  // Bibit Reksa Dana (IDR, child holder) — 36-month Sparplan + dividends.
  // =========================================================================
  for (let i = 0; i < 36; i++) {
    const monthsAgo = 36 - i;
    const quantity = dec(300 + pseudoRandom(i * 3) * 300, 2);
    const price = dec(1350 + pseudoRandom(i * 11) * 200, 2);
    txRows.push(
      // The monthly top-up of the Bibit cash account: the plan's amount plus Rp100,000 that
      // stays behind, so the account holds a small balance (under Rp4M with its distributions) — its
      // interest (below) is exempt under the Rp7.5M rule.
      {
        portfolioId: mfPortfolio.id,
        instrumentId: null,
        type: "deposit",
        quantity: "0",
        price: new Decimal(quantity).mul(price).add(100_000).toFixed(2),
        fees: "0",
        currency: "IDR",
        executedAt: monthsAgoDate(monthsAgo, 9),
      },
      {
        portfolioId: mfPortfolio.id,
        instrumentId: rdSaham.id,
        type: "savings_plan",
        quantity,
        price,
        fees: "0",
        currency: "IDR",
        executedAt: monthsAgoDate(monthsAgo),
        savingsPlanId: "rdsaham-sparplan",
      },
    );
  }
  // The long-named money market fund (see its instrument above): bought and redeemed the
  // same day at one price, so it adds two Activity rows and no holding, value or gain.
  for (const [type, hour] of [
    ["buy", 9],
    ["sell", 11],
  ] as const) {
    txRows.push({
      portfolioId: mfPortfolio.id,
      instrumentId: longFund.id,
      type,
      quantity: "100",
      price: "1500",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(40, hour),
    });
  }
  // Reksa dana dividends (annual distributions)
  txRows.push(
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "85000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "110000",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "125000",
      currency: "IDR",
      executedAt: daysAgo(350),
    },
    // Broker promo bonus
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "bonus_cash",
      quantity: "0",
      price: "25000",
      currency: "IDR",
      executedAt: daysAgo(1200),
    },
  );

  // =========================================================================
  // DKB Tagesgeld (EUR, cash-inside boundary) — deposits, withdrawals,
  // quarterly interest, bonus cash, and an adjustment correction.
  // =========================================================================
  txRows.push(
    // 2020: Initial deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "3000",
      currency: "EUR",
      executedAt: daysAgo(2100),
    },
    // 2021: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "2000",
      currency: "EUR",
      executedAt: daysAgo(1800),
    },
    // 2021: Interest (quarterly)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "3.75",
      currency: "EUR",
      executedAt: daysAgo(1750),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "3.75",
      currency: "EUR",
      executedAt: daysAgo(1660),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "4.50",
      currency: "EUR",
      executedAt: daysAgo(1570),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "4.50",
      currency: "EUR",
      executedAt: daysAgo(1480),
    },
    // 2022: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "1500",
      currency: "EUR",
      executedAt: daysAgo(1500),
    },
    // 2022: Withdrawal
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "withdrawal",
      quantity: "0",
      price: "1000",
      currency: "EUR",
      executedAt: daysAgo(1350),
    },
    // 2022: Interest (rising rates)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "8.25",
      currency: "EUR",
      executedAt: daysAgo(1300),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "12.50",
      currency: "EUR",
      executedAt: daysAgo(1200),
    },
    // 2023: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "2000",
      currency: "EUR",
      executedAt: daysAgo(1100),
    },
    // 2023: Broker sign-up bonus
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "bonus_cash",
      quantity: "0",
      price: "50",
      currency: "EUR",
      executedAt: daysAgo(1080),
    },
    // 2023: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "22.50",
      currency: "EUR",
      executedAt: daysAgo(1000),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "28.75",
      currency: "EUR",
      executedAt: daysAgo(900),
    },
    // 2024: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "1200",
      currency: "EUR",
      executedAt: daysAgo(800),
    },
    // 2024: Withdrawal
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "withdrawal",
      quantity: "0",
      price: "800",
      currency: "EUR",
      executedAt: daysAgo(600),
    },
    // 2024: Cash adjustment (correction)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "adjustment",
      quantity: "0",
      price: "35.50",
      currency: "EUR",
      executedAt: daysAgo(550),
    },
    // 2024: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "32.00",
      currency: "EUR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "34.50",
      currency: "EUR",
      executedAt: daysAgo(450),
    },
    // 2025: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "36.20",
      currency: "EUR",
      executedAt: daysAgo(350),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "38.10",
      currency: "EUR",
      executedAt: daysAgo(150),
    },
  );

  // =========================================================================
  // RDN cash interest (Indonesian bank interest: 20% final, exempt while the balance is at
  // most Rp7.5M — docs/tax.md). Stockbit's RDN gets one funding deposit that keeps it
  // Rp25M above everything its trades ever drew, so its interest is taxed; the child's
  // Bibit account only holds the Rp100,000 left over from each monthly top-up (above), so
  // its interest is exempt. Quarterly, in the last year.
  // =========================================================================
  {
    // Lowest running cash of Stockbit's trades, in the same ledger the app derives.
    let running = new Decimal(0);
    let lowest = new Decimal(0);
    const stockbitRows = txRows
      .filter((r) => r.portfolioId === idPortfolio.id)
      .sort((a, b) => a.executedAt!.getTime() - b.executedAt!.getTime());
    for (const r of stockbitRows) {
      running = running.add(
        cashFlow({
          instrumentId: r.instrumentId ?? null,
          type: r.type,
          quantity: r.quantity ?? "0",
          price: r.price ?? "0",
          fees: r.fees ?? "0",
          currency: r.currency,
          executedAt: r.executedAt!,
          kind: r.kind ?? null,
          tax: r.tax ?? null,
        }),
      );
      if (running.lt(lowest)) lowest = running;
    }
    const funding = lowest.neg().div(1_000_000).ceil().mul(1_000_000).add(25_000_000);
    const firstTrade = stockbitRows[0]!.executedAt!;
    txRows.push({
      portfolioId: idPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: funding.toFixed(2),
      fees: "0",
      currency: "IDR",
      executedAt: new Date(firstTrade.getTime() - 86_400_000),
    });
    const interest = (portfolioId: string, price: string, days: number) => ({
      portfolioId,
      instrumentId: null,
      type: "interest" as const,
      quantity: "0",
      price,
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(days),
    });
    for (const [days, stockbit, bibit] of [
      [270, "61500", "6200"],
      [180, "62800", "6900"],
      [90, "64100", "7600"],
    ] as const) {
      txRows.push(interest(idPortfolio.id, stockbit, days), interest(mfPortfolio.id, bibit, days));
    }
  }

  // =========================================================================
  // Interactive Brokers (EUR, Germany) — the US basket above, one buy each. (VWCE, held by Trade
  // Republic and the Kinderdepot below, is the same instrument in two depots: two map cells.)
  // =========================================================================
  for (const inst of basket) {
    const [, , , , buy, quantity, days] = US_BASKET.find(([symbol]) => symbol === inst.symbol)!;
    txRows.push({
      portfolioId: ibkrPortfolio.id,
      instrumentId: inst.id,
      type: "buy",
      quantity,
      price: buy,
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(days),
    });
  }

  // =========================================================================
  // Trade Republic Kinderdepot (EUR, child, Germany) — a VWCE savings plan (up to 4 monthly
  // executions in the current year; in January its single execution sits in the prior December).
  // =========================================================================
  // One monthly execution per completed month of the current calendar year (up to 4), or 1
  // month back in January so `demoSnapshotWalk` always has a multi-day grid while keeping a
  // steady 1-month cadence and active status on every day of the year.
  const kidPrices = ["105.20", "108.90", "112.40", "116.00"] as const;
  const kidCount = Math.max(1, Math.min(now.getUTCMonth(), kidPrices.length));
  const kidOffsets = Array.from({ length: kidCount }, (_, idx) => kidCount - idx);
  const kidPricesSlice = kidPrices.slice(kidPrices.length - kidOffsets.length);
  for (const [i, monthsBack] of kidOffsets.entries()) {
    txRows.push({
      portfolioId: kidPortfolio.id,
      instrumentId: vwce.id,
      type: "savings_plan",
      quantity: "3",
      price: kidPricesSlice[i]!,
      fees: "0",
      currency: "EUR",
      executedAt: monthsAgoDate(monthsBack),
    });
  }

  // A Trade Republic CSV re-import, read back as one draft for its own Savings plan row:
  // that row is marked as CSV-sourced so the draft is a same-source duplicate. The source
  // changes no figure, only the row's source chip.
  const vwcePlan = txRows.filter(
    (r) =>
      r.portfolioId === trPortfolio.id && r.instrumentId === vwce.id && r.type === "savings_plan",
  );
  vwcePlan[0]!.source = "csv";

  await db.insert(transactions).values(txRows);

  // The itemised taxes of the two taxed dividends above, as a broker's dividend statement
  // carries them (`transaction_sources.tax_components`, read by `loadItemisedTaxes`). Each sums
  // to its row's `tax`. No stored document: the rows exist for the Tax page's withheld-by-kind
  // and foreign-tax drill-downs (scenes `tax-withheld`, `tax-country`).
  const WITHHELD_SOURCES: [string, Record<string, string>][] = [
    ["vwce-dividend-withheld", { kapitalertragsteuer: "7.01", solidaritaetszuschlag: "0.39" }],
    [
      "msft-dividend-withheld",
      { quellensteuer: "1.62", kapitalertragsteuer: "1.08", solidaritaetszuschlag: "0.06" },
    ],
  ];
  await db.insert(transactionSources).values(
    WITHHELD_SOURCES.map(([key, taxComponents]) => {
      const id = demoId(SEED_EMAIL, "transaction", key);
      const row = txRows.find((r) => r.id === id)!;
      return {
        id: demoId(SEED_EMAIL, "transaction-source", key),
        transactionId: id,
        sourceType: "pdf" as const,
        externalId: `demo:${key}`,
        tax: row.tax,
        perShare: row.perShare,
        shares: row.shares,
        taxComponents,
      };
    }),
  );

  await seedDraftImport(db, user.id, trPortfolio.id, vwcePlan[0]!, vwcePlan[1]!, daysAgo);

  // --- Last prices (drives live valuation without hitting a market-data provider —
  // see MARKET_DATA_TTL_MS in the orchestrator env) + previous close for day-change. ---

  const asOf = now;

  // --- Corporate actions (stock splits, mergers, etc.) ---
  // The engine applies splits via this table — `ev.ca.ratio` in holdings.ts,
  // lots.ts, and trade-log/compute.ts — not via transaction rows. A `split`
  // transaction is a no-op (QTY_AFFECTING_TYPES in holdings.ts excludes it).
  // Without this row, AAPL would be 5 + 10 − 15 = 0 shares (position closed,
  // no partial position left for the report/trade-log screens to show).
  await db.insert(corporateActions).values({
    instrumentId: aapl.id,
    type: "split",
    ratio: "4",
    exDate: isoDate(daysAgo(1950)),
    terms: "4-for-1 stock split",
  });
  const lastPriceRows: (typeof lastPrices.$inferInsert)[] = [
    { instrumentId: bbca.id, price: "10150", previousClose: "10025", currency: "IDR", asOf },
    { instrumentId: bbri.id, price: "4850", previousClose: "4780", currency: "IDR", asOf },
    { instrumentId: byon.id, price: "1280", previousClose: "1250", currency: "IDR", asOf },
    { instrumentId: goto_.id, price: "210", previousClose: "205", currency: "IDR", asOf },
    { instrumentId: tlkm.id, price: "3980", previousClose: "4010", currency: "IDR", asOf },
    { instrumentId: ori020.id, price: "1000000", previousClose: "1000000", currency: "IDR", asOf },
    { instrumentId: ori023.id, price: "1005000", previousClose: "1004200", currency: "IDR", asOf },
    { instrumentId: gsrt.id, price: "1000000", previousClose: "1000000", currency: "IDR", asOf },
    {
      instrumentId: sbr015t2.id,
      price: "1000000",
      previousClose: "1000000",
      currency: "IDR",
      asOf,
    },
    { instrumentId: vwce.id, price: "118.40", previousClose: "117.10", currency: "EUR", asOf },
    { instrumentId: iwda.id, price: "89.75", previousClose: "89.20", currency: "EUR", asOf },
    { instrumentId: vfv.id, price: "142.50", previousClose: "141.20", currency: "CAD", asOf },
    { instrumentId: aapl.id, price: "228.90", previousClose: "231.50", currency: "USD", asOf },
    { instrumentId: msft.id, price: "412.30", previousClose: "408.60", currency: "USD", asOf },
    { instrumentId: xau.id, price: "1520000", previousClose: "1510000", currency: "IDR", asOf },
    { instrumentId: rdSaham.id, price: "1850", previousClose: "1842", currency: "IDR", asOf },
    { instrumentId: longFund.id, price: "1500", previousClose: "1500", currency: "IDR", asOf },
    ...basket.map((inst) => {
      const [, , price, previousClose] = US_BASKET.find(([symbol]) => symbol === inst.symbol)!;
      return { instrumentId: inst.id, price, previousClose, currency: "USD", asOf };
    }),
  ];
  await db.insert(lastPrices).values(lastPriceRows);

  // --- Daily closes (`prices`) for YTD change and sparklines (#1343) ---
  // Runs from 5 days before 1 January of the demo year through yesterday, ending verbatim
  // on each instrument's `lastPrices.previousClose`. `SHOP` starts on 2 January instead, so
  // "This year" also keeps a priced position with no pre-year close (hatched unmeasured).
  // `PRIVBOND` has neither `lastPrices` nor `prices` rows (valued at cost on every basis).
  const demoYear = now.getUTCFullYear();
  const seriesStart = `${demoYear - 1}-12-27`;
  const shopStart = `${demoYear}-01-02`;
  const seriesEnd = isoDate(daysAgo(1));
  const instMeta = new Map<string, { symbol: string; assetClass: string }>(
    [
      bbca,
      bbri,
      byon,
      goto_,
      tlkm,
      ori020,
      ori023,
      gsrt,
      sbr015t2,
      vwce,
      iwda,
      vfv,
      aapl,
      msft,
      xau,
      rdSaham,
      longFund,
      ...basket,
      ...goldPlanInsts,
    ].map((i) => [i.id, { symbol: i.symbol, assetClass: i.assetClass }]),
  );
  const priceSeriesInputs = [
    ...lastPriceRows,
    ...goldPlanInsts.map((i) => ({
      instrumentId: i.id,
      price: GOLD_PLAN_PRICE.price,
      previousClose: GOLD_PLAN_PRICE.previousClose,
      currency: i.currency,
      asOf,
    })),
  ];
  const priceRows: (typeof prices.$inferInsert)[] = [];
  for (const [idx, lp] of priceSeriesInputs.entries()) {
    const meta = instMeta.get(lp.instrumentId);
    if (!meta || !lp.previousClose) continue;
    // Leave SHOP without a pre-year close so "This year" renders an unmeasured priced cell.
    // On the first days of January (when `seriesEnd <= shopStart`), fall back to `seriesStart`
    // so SHOP still has at least 2 closes for a sparkline; PRIVBOND stays unmeasured (at cost).
    const start = meta.symbol === "SHOP" && seriesEnd > shopStart ? shopStart : seriesStart;
    if (start > seriesEnd) continue;
    const isFlat =
      meta.symbol === "ORI020" ||
      meta.symbol === "GSRT" ||
      meta.symbol === "SBR015T2" ||
      meta.symbol === LONG_SYMBOL_FUND;
    let ytdTarget = 0;
    let noise = 0;
    if (!isFlat) {
      if (meta.symbol === "ORI023") {
        ytdTarget = 0.008;
        noise = 0.001;
      } else if (meta.assetClass === "gold") {
        ytdTarget = 0.19;
        noise = 0.012;
      } else {
        const r = pseudoRandom(idx * 19 + meta.symbol.charCodeAt(0) * 7 + meta.symbol.length * 13);
        ytdTarget = idx % 3 === 1 ? -(0.03 + r * 0.19) : 0.04 + r * 0.34;
        noise = 0.018;
      }
    }
    const series = demoPriceSeries({
      start,
      end: seriesEnd,
      previousClose: lp.previousClose,
      ytdTarget,
      noise,
      seed: idx * 1000 + meta.symbol.charCodeAt(0) * 17,
    });
    for (const pt of series) {
      priceRows.push({
        instrumentId: lp.instrumentId,
        date: pt.date,
        close: pt.close,
        currency: lp.currency,
      });
    }
  }
  for (let i = 0; i < priceRows.length; i += 1000) {
    await db.insert(prices).values(priceRows.slice(i, i + 1000));
  }

  // --- FX rates — daily history 2020-today for every currency pair the
  // seeded holdings actually need. See fx.ts: rows are (base=from, quote=to,
  // date), read for `quote = displayCurrency`. IDR is the default aggregate
  // display currency; EUR/USD/CAD are the foreign currencies any holding has. EUR is
  // seeded as a display currency too (IDR→EUR, plus the USD/CAD→EUR legs): the DE tax
  // screenshots render in euros, and with FX_PROVIDER=none nothing else fills the pair.

  // Scope cleanup to only the pairs this seed owns — the table is global
  // reference data shared with other users/devs on a shared dev DB, so
  // `delete(fxRates)` would nuke everyone else's cache.
  const seededPairs = [
    { base: "EUR", quote: "IDR" },
    { base: "IDR", quote: "EUR" },
    { base: "USD", quote: "IDR" },
    { base: "USD", quote: "EUR" },
    { base: "CAD", quote: "IDR" },
    { base: "CAD", quote: "EUR" },
  ];
  for (const { base, quote } of seededPairs) {
    await db.delete(fxRates).where(and(eq(fxRates.base, base), eq(fxRates.quote, quote)));
  }

  // Quarterly anchors for the three IDR legs only; every other rate is derived, so all
  // conversion paths agree (USD→EUR × EUR→IDR == USD→IDR, same for CAD).
  const fxStartDate = new Date(Date.UTC(2020, 0, 1));
  const quartersSinceStart = (now.getUTCFullYear() - 2020) * 4 + Math.floor(now.getUTCMonth() / 3);
  const anchors: { date: Date; eurIdr: number; usdIdr: number; cadIdr: number }[] = [];
  for (let q = 0; q <= quartersSinceStart; q++) {
    const date = new Date(fxStartDate);
    date.setUTCMonth(date.getUTCMonth() + q * 3);
    if (date > now) break;
    const t = q / quartersSinceStart; // 0 at 2020-01, 1 at now
    anchors.push({
      date,
      // EUR/IDR: 15200 → 17450 (gradual rise)
      eurIdr: 15200 + t * 2250 + pseudoRandom(q * 13) * 300,
      // USD/IDR: 13600 → 16100
      usdIdr: 13600 + t * 2500 + pseudoRandom(q * 17) * 250,
      // CAD/IDR: 10500 → 11900
      cadIdr: 10500 + t * 1400 + pseudoRandom(q * 29) * 200,
    });
  }

  // End the series on today at the trend's end value, so the last partial quarter keeps moving
  // instead of holding flat from the latest quarter start.
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (anchors[anchors.length - 1]!.date < todayStart) {
    anchors.push({
      date: todayStart,
      eurIdr: 15200 + 2250 + pseudoRandom(13) * 300,
      usdIdr: 13600 + 2500 + pseudoRandom(17) * 250,
      cadIdr: 10500 + 1400 + pseudoRandom(29) * 200,
    });
  }

  // One row per calendar day, linearly interpolated between anchors (today's row is the
  // final anchor). A date more than FX_MAX_CARRY_FORWARD_DAYS
  // from a row would make getFxRatesForDates fetch live rates and splice them over the seeded
  // walk — a step in the aggregate history — so the table must have no such gaps.
  const DAY_MS = 86_400_000;
  const fxRows: (typeof fxRates.$inferInsert)[] = [];
  let seg = 0;
  for (let ms = fxStartDate.getTime(); ms <= now.getTime(); ms += DAY_MS) {
    while (seg < anchors.length - 1 && anchors[seg + 1]!.date.getTime() <= ms) seg++;
    const lo = anchors[seg]!;
    const hi = anchors[seg + 1];
    const f = hi ? (ms - lo.date.getTime()) / (hi.date.getTime() - lo.date.getTime()) : 0;
    const at = (a: number, b: number | undefined) => (b === undefined ? a : a + (b - a) * f);
    const eurIdr = new Decimal(at(lo.eurIdr, hi?.eurIdr).toFixed(0));
    const usdIdr = new Decimal(at(lo.usdIdr, hi?.usdIdr).toFixed(0));
    const cadIdr = new Decimal(at(lo.cadIdr, hi?.cadIdr).toFixed(0));
    const dateStr = isoDate(new Date(ms));
    // Significant digits, not decimal places: IDR→EUR (~0.00006) would keep only ~6 at 10 dp.
    const row = (base: string, quote: string, rate: Decimal) => ({
      base,
      quote,
      rate: rate.toSignificantDigits(20).toFixed(),
      date: dateStr,
    });
    fxRows.push(
      row("EUR", "IDR", eurIdr),
      // The inverse (to 20 significant digits), so IDR→EUR→IDR round-trips.
      row("IDR", "EUR", new Decimal(1).div(eurIdr)),
      row("USD", "IDR", usdIdr),
      row("USD", "EUR", usdIdr.div(eurIdr)),
      row("CAD", "IDR", cadIdr),
      row("CAD", "EUR", cadIdr.div(eurIdr)),
    );
  }
  for (let i = 0; i < fxRows.length; i += 1000) {
    await db.insert(fxRates).values(fxRows.slice(i, i + 1000));
  }

  // --- Portfolio snapshots (daily net-worth history → dashboard/savings charts). ---
  // Each portfolio's history is built from its REAL boundary flows (#1020): exactly the
  // flows the per-year XIRR reads (`boundaryFlowsAt`, kind-aware, under the portfolio's own
  // `cashCounted` boundary, each converted to the base currency at its own date's rate),
  // on their real dates. From the first flow, the value walks forward day by day:
  //
  //   V_t = V_{t−1} · (1 + r_t) + F_t,   r_t = drift + noise_t
  //
  // with F_t the day's net contribution and a deterministic noise term (partly the
  // `marketShock` and yearly regime of the seeded ^GSPC closes below, #1029). `drift` is solved
  // by bisection so today's V equals the live valuation. Because the flows are the XIRR's
  // flows and the values are their consequence, each year's XIRR and TWR describe the same
  // path; a synthetic contribution schedule (the old "10 units, then 1 every 30 days")
  // paired the real flows with a NAV that never received them.
  //
  // One scale for all three columns: `netWorth` = V; `marketValue` and `effectiveFlow` =
  // V and F times the securities sleeve's share of today's net worth. In this dataset that
  // share is exactly 1 for every outside-boundary portfolio without a loan (net worth is the
  // securities), a little above 1 for the gold depot (its open purchase plan is a liability
  // net worth subtracts), and 0 for the cash-only Tagesgeld (cash inside its boundary, no
  // securities), so TWR, which reads only the sleeve, ignores the Tagesgeld as the daily job
  // does. Scaling V and F by the same share keeps TWR's 1 + r_t = (V_t − flow_t) / V_{t−1}
  // recovering r_t exactly. Today's flow (none in this dataset) lands on today's row.
  //
  // A modelling choice, not the daily job's bookkeeping: outside the boundary a sell,
  // dividend or coupon is money leaving to the investor, so here it leaves the sleeve
  // too (a negative `effectiveFlow` that day), where the job values the securities alone
  // and books only trades. Each day's (value, flow) pair is self-consistent either way.
  //
  // The walk is anchored to the live valuation: today's point is exactly what
  // `recordDailySnapshots` (services/snapshots.ts) will write for the portfolio — same
  // `valuePortfolio` call, same summary fields per column — so the job's first run
  // doesn't put a visible step into the history chart on the seed date (#989). The
  // valuation reads the `lastPrices`/FX/corporate-action rows inserted above; the stub
  // quote service throws for every instrument except the at-cost bond so any other
  // missing price row fails the seed instead of reaching a live provider. The flows
  // convert with the seeded, triangular `fx_rates` rows above (#1006/#1021), which
  // cover every day since before the first transaction.

  // Allow only the intentionally unpriced at-cost bond to miss the cache and fall back to
  // cost basis, matching the live valuation path without hitting any network provider.
  // Any other missing lastPrices row or unexpected member access still fails the seed.
  const unpricedIds = new Set<string>([privBond.id]);
  const offlineQuotes = new Proxy({} as MarketDataService, {
    get(_target, prop) {
      if (prop === "getQuotes") {
        return async (refs: { id: string; ref: { symbol: string } }[]) => {
          const unexpected = refs.filter((r) => !unpricedIds.has(r.id));
          if (unexpected.length > 0) {
            throw new Error(
              `seed-demo: unexpected quote lookup for ${unexpected.map((r) => r.ref.symbol).join(", ")} — every seeded instrument except the at-cost position needs a fresh lastPrices row`,
            );
          }
          return {};
        };
      }
      throw new Error(
        `seed-demo: valuation reached the quote service (${String(prop)}) — every seeded instrument needs a fresh lastPrices row`,
      );
    },
  });
  // `readThroughQuotes` measures freshness against the wall clock, not `NOW`; the rows were
  // stamped at `NOW` a moment ago, so any generous TTL keeps them fresh.
  const ANCHOR_TTL_MS = 24 * 60 * 60 * 1000;

  /**
   * Daily noise amplitude around the solved drift (0: a smooth savings-account path), and
   * the seed of the walk's own share of it (the rest is the shared `marketShock`, #1029).
   */
  const walkParams: { portfolio: typeof portfolios.$inferSelect; noise: number; seed: number }[] = [
    { portfolio: idPortfolio, noise: 0.012, seed: 10_000 },
    { portfolio: trPortfolio, noise: 0.01, seed: 20_000 },
    { portfolio: goldPortfolio, noise: 0.008, seed: 30_000 },
    { portfolio: mfPortfolio, noise: 0.004, seed: 40_000 },
    { portfolio: cashPortfolio, noise: 0, seed: 0 },
    { portfolio: ibkrPortfolio, noise: 0.005, seed: 50_000 },
    { portfolio: kidPortfolio, noise: 0.004, seed: 60_000 },
  ];
  const ownLoading = Math.sqrt(1 - MARKET_LOADING ** 2);
  // Chunk the inserts — PGlite/postgres both handle a few thousand rows fine in one
  // call, but batching keeps this robust if the portfolio/day count grows later.
  const CHUNK = 500;

  // Each portfolio's live valuation and real boundary flows, first: the benchmark below
  // starts a quarter before the earliest flow, and the walks then load on its regime.
  const valued: ((typeof walkParams)[number] & {
    summary: Awaited<ReturnType<typeof valuePortfolio>>["summary"];
    flows: ReturnType<typeof boundaryFlowsAt>;
  })[] = [];
  for (const params of walkParams) {
    const { portfolio } = params;
    const { summary, coreTxns, corporateActions } = await valuePortfolio(
      db,
      offlineQuotes,
      ANCHOR_TTL_MS,
      portfolio.id,
      portfolio.baseCurrency,
      undefined,
      portfolio.cashCounted,
      undefined,
      now,
    );
    if (summary.fxMissingCurrencies.length > 0) {
      // The daily job would skip this portfolio; anchoring to a partial value is wrong.
      throw new Error(
        `seed-demo: no FX rate for ${summary.fxMissingCurrencies.join(", ")} → ${portfolio.baseCurrency}`,
      );
    }
    const flows = boundaryFlowsAt(
      coreTxns,
      portfolio.cashCounted ? "inside" : "outside",
      portfolio.baseCurrency,
      await fxAtFlowDates(db, coreTxns, portfolio.baseCurrency),
      corporateActions,
    );
    valued.push({ ...params, summary, flows });
  }

  // --- Benchmark closes (^GSPC, the default reference index) (#1029). ---
  // Without seeded closes the demo fetched live ^GSPC history, so the Insights benchmark
  // card needed the network, changed from run to run, and correlated ≈0 with the
  // deterministic walks below. The seeded series walks on the same `marketShock` the
  // portfolio walks load on: up to ±1.5% a day (RMS about 0.9%, an index's usual daily
  // move), in USD like the real index, from a quarter before the first snapshot (late 2020
  // in this dataset) to about the real level today. `demoBenchmarkWalk` bridges it through
  // the real index's year-end closes, so each calendar year returns what the S&P 500 did;
  // left to the shocks alone, a year came out anywhere from −4% to +51% (2022, a −19% year).
  //
  // One row per calendar day, weekends included, from that start through today.
  // `ensureBenchmarkPrices` then finds every snapshot date covered and never fetches: it
  // wants an exact row for today and yesterday whatever the weekday, so weekday-only rows
  // would fetch whenever the demo is seeded on a weekend. `computeActiveReturn` pairs the
  // two series by exact date, so daily rows also give the card every snapshot day
  // (about 2,100 pairs instead of about 1,500).
  const BENCHMARK_NOISE = 0.03;
  const firstFlowKey = valued
    .flatMap((v) => v.flows.map((f) => toDateKey(f.date)))
    .reduce((min, d) => (d < min ? d : min), isoDate(now));
  const benchmarkWalk = demoBenchmarkWalk({
    start: isoDate(new Date(Date.parse(`${firstFlowKey}T00:00:00.000Z`) - 92 * DAY_MS)),
    today: isoDate(now),
    yearEnds: DEMO_GSPC_YEAR_END_CLOSES,
    todayClose: DEMO_GSPC_TODAY.close,
    noise: (daysAgoN) => BENCHMARK_NOISE * marketShock(daysAgoN),
  });
  const benchmarkRows: (typeof benchmarkPrices.$inferInsert)[] = benchmarkWalk.map((p) => ({
    userId: user.id,
    symbol: "^GSPC",
    date: p.date,
    close: dec(p.close),
    currency: "USD",
    source: "demo",
  }));
  for (let i = 0; i < benchmarkRows.length; i += CHUNK) {
    await db.insert(benchmarkPrices).values(benchmarkRows.slice(i, i + CHUNK));
  }
  /** The benchmark's bridge drift (its yearly regime), keyed by days before `NOW`. */
  const marketRegime = (daysAgoN: number) =>
    benchmarkWalk[benchmarkWalk.length - 1 - daysAgoN]?.drift ?? 0;

  const snapshotRows: (typeof portfolioSnapshots.$inferInsert)[] = [];
  for (const { portfolio, noise, seed, summary, flows } of valued) {
    const walk = demoSnapshotWalk({
      flows,
      today: isoDate(now),
      target: Number(summary.netWorth),
      // The regime at the shock's own relative loading: a walk with a tenth of the index's
      // shock exposure also takes a tenth of its yearly drift, so a year the index fell is
      // a weaker year here too, and the Tagesgeld (noise 0) stays smooth.
      noise: (daysAgoN) =>
        noise *
        (MARKET_LOADING * marketShock(daysAgoN) +
          ownLoading * (pseudoRandom(daysAgoN + seed) - 0.5) +
          (MARKET_LOADING / BENCHMARK_NOISE) * marketRegime(daysAgoN)),
      label: portfolio.name,
    });
    const netWorth = Number(summary.netWorth);
    const sleeve = netWorth === 0 ? 0 : Number(summary.totalMarketValue) / netWorth;
    for (const { date, value, flow } of walk) {
      // Today's row takes the summary strings verbatim: `dec()` rounds to 2 dp, and the
      // row must equal what the job writes exactly.
      const isToday = date === isoDate(now);
      snapshotRows.push({
        portfolioId: portfolio.id,
        date,
        netWorth: isToday ? summary.netWorth : dec(value),
        marketValue: isToday ? summary.totalMarketValue : dec(value * sleeve),
        effectiveFlow: dec(flow * sleeve),
        currency: portfolio.baseCurrency,
      });
    }
  }
  for (let i = 0; i < snapshotRows.length; i += CHUNK) {
    await db.insert(portfolioSnapshots).values(snapshotRows.slice(i, i + CHUNK));
  }

  // --- Allocation targets (aggregate asset-class mix → dashboard drift hint). ---

  await db.insert(allocationTargets).values([
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "equity",
      targetPct: "40",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "etf",
      targetPct: "25",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "gold",
      targetPct: "10",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "bond",
      targetPct: "15",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "mutual_fund",
      targetPct: "10",
    },
  ]);

  if (patOutPath) {
    await writeFile(patOutPath, secret, "utf8");
  }

  console.log(`Demo data seeded for user ${user.id} (${txRows.length} transactions).`);
}

// Allow running directly: `tsx src/db/seed-demo.ts [patOutPath]`.
const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) {
  await ensureDb();
  await seedDemo(process.argv[2]);
  await closeDb();
}
