import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Decimal } from "decimal.js";
import { eq } from "drizzle-orm";
import { trConnections } from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { syncTrConnection } from "../../src/services/pytr/sync.js";
import { enc, runnerWith, makeConnection } from "./pytr-sync-helpers.js";

describe("syncTrConnection", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  it("reconciles derived cash against TR's reported balance using the full event timeline", async () => {
    const conn = await makeConnection("reconcile");
    const db = getDb();
    // A €500 deposit; derived cash from mapping = 500. TR reports 480 → diff -20.
    // Crucially: nothing is pre-confirmed in transactions — reconciliation no longer reads
    // from the DB, so even a brand-new import (zero confirmed rows) gives a correct diff.
    const evs = [
      {
        id: "d-1",
        timestamp: "2026-03-02T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 500,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: 480 }] },
    }));

    const result = await syncTrConnection(db, enc, runner, conn);
    expect(result.reconciliation?.cash).toEqual([
      { currency: "EUR", reported: "480", derived: "500", diff: "-20.00" },
    ]);

    const [updated] = await db.select().from(trConnections).where(eq(trConnections.id, conn.id));
    expect((updated.lastReconciliation as { cash: unknown[] }).cash).toHaveLength(1);
    // First sync has no prior baseline, so no incremental drift is reported yet.
    expect(result.reconciliation?.cash[0]).not.toHaveProperty("driftSincePrev");
  });

  it("reconciliation is boundary-agnostic: cash-outside still derives from the full timeline (#326)", async () => {
    // Reconciliation is derived from the full feed timeline, never from the staged rows —
    // TR's reported balance must match ours whatever the portfolio's boundary is. The
    // deposit (+500) minus card spend (-12.5) = 487.5 derived.
    const conn = await makeConnection("reconcile-cash-outside", false);
    const db = getDb();
    const evs = [
      {
        id: "ro-dep",
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 500,
        currency: "EUR",
      },
      {
        id: "ro-card",
        timestamp: "2026-03-02T10:00:00.000Z",
        eventType: "CARD_TRANSACTION",
        amount: -12.5,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: 487.5 }] },
    }));

    const result = await syncTrConnection(db, enc, runner, conn);
    // Both cash movements are staged (they are imported whatever the boundary is)...
    expect(result.drafts).toBe(2);
    // ...and reconciliation derived the full balance and matches TR exactly (zero drift).
    expect(result.reconciliation?.cash).toEqual([
      { currency: "EUR", reported: "487.5", derived: "487.5", diff: "0.00" },
    ]);
  });

  it("reports incremental drift vs the previous sync's reconciliation", async () => {
    const conn = await makeConnection("reconcile-drift");
    const db = getDb();
    const evs = [
      {
        id: "d-1",
        timestamp: "2026-03-02T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 500,
        currency: "EUR",
      },
    ];

    // Sync 1: TR reports 480 → diff -20.00 (no baseline yet → no drift).
    const r1 = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({
        events: evs,
        sessionData: "J",
        summary: { cash: [{ currency: "EUR", amount: 480 }] },
      })),
      conn,
    );
    expect(r1.reconciliation?.cash[0]).toMatchObject({ diff: "-20.00" });

    // Reload the connection so it carries the stored lastReconciliation, then sync again with
    // a slightly different reported balance (478 → diff -22.00). The diff moved by -2.00.
    const [reloaded] = await db.select().from(trConnections).where(eq(trConnections.id, conn.id));
    const r2 = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({
        events: evs,
        sessionData: "J",
        summary: { cash: [{ currency: "EUR", amount: 478 }] },
      })),
      reloaded,
    );
    expect(r2.reconciliation?.cash[0]).toMatchObject({
      reported: "478",
      derived: "500",
      diff: "-22.00",
      driftSincePrev: "-2.00",
    });
  });

  it("reconciles positions against TR's compactPortfolio snapshot", async () => {
    const conn = await makeConnection("reconcile-positions");
    const db = getDb();
    // One buy of 10 shares of DE0007236101. TR reports 12 → diff = 2.
    const evs = [
      {
        id: "pos-1",
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "ORDER_EXECUTED",
        amount: -1000,
        shares: 10,
        isin: "DE0007236101",
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      summary: {
        cash: [{ currency: "EUR", amount: 0 }],
        positions: [{ isin: "DE0007236101", qty: "12.000000" }],
      },
    }));

    const result = await syncTrConnection(db, enc, runner, conn);
    expect(result.reconciliation?.positions).toBeDefined();
    const pos = result.reconciliation!.positions!;
    const siemens = pos.find((p) => p.isin === "DE0007236101");
    expect(siemens).toBeDefined();
    // Derived = 10 (from the buy event), reported = 12, diff = 2
    expect(new Decimal(siemens!.reported).toFixed(0)).toBe("12");
    expect(new Decimal(siemens!.derived).toFixed(0)).toBe("10");
    expect(new Decimal(siemens!.diff).toFixed(0)).toBe("2");

    const [updated] = await db.select().from(trConnections).where(eq(trConnections.id, conn.id));
    const rec = updated.lastReconciliation as { positions?: unknown[] };
    expect(Array.isArray(rec.positions)).toBe(true);
    expect((rec.positions as unknown[]).length).toBeGreaterThan(0);
  });

  it("stores no positions field when summary has no positions", async () => {
    const conn = await makeConnection("reconcile-no-positions");
    const db = getDb();
    const evs = [
      {
        id: "d-1",
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 100,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: 100 }] },
      // No positions field in summary → reconcilePositions returns undefined
    }));

    const result = await syncTrConnection(db, enc, runner, conn);
    expect(result.reconciliation?.positions).toBeUndefined();
  });

  it("reconciles correctly even before any events are confirmed (fresh full import)", async () => {
    const conn = await makeConnection("reconcile-fresh");
    const db = getDb();
    // Full import: all events are staged drafts, none confirmed. Derived cash must still
    // be non-zero (was always 0 before the fix because it read from transactions table).
    const evs = [
      {
        id: "e-1",
        timestamp: "2026-01-01T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 1000,
        currency: "EUR",
      },
      {
        id: "e-2",
        timestamp: "2026-01-02T10:00:00.000Z",
        eventType: "CARD_TRANSACTION",
        amount: -50,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: 950 }] },
    }));

    // Nothing pre-confirmed (simulates a brand-new full import with 0 rows in transactions).
    const result = await syncTrConnection(db, enc, runner, conn);
    expect(result.reconciliation?.cash).toEqual([
      // deposit 1000 - card withdrawal 50 = 950; TR reports 950 → diff 0.
      { currency: "EUR", reported: "950", derived: "950", diff: "0.00" },
    ]);
  });

  it("reconcile cash correctly subtracts sell tax (regression: omitted tax overstated derived)", async () => {
    const conn = await makeConnection("reconcile-sell-tax");
    const db = getDb();
    // A sell of 5 shares at 100 gross each = 500 notional; 1 fee; 2 tax withheld.
    // Net cash TR reports: 500 − 1 − 2 = 497 EUR.
    // Before the fix, `tax` was not passed to CoreTransaction → cashFlow() treated it as 0
    // → derived was 499 (wrong, over by 2).  After the fix derived must be 497 (= 500 − 1 − 2).
    const evs = [
      {
        id: "sell-1",
        timestamp: "2026-04-01T10:00:00.000Z",
        eventType: "ORDER_EXECUTED",
        amount: 497, // net cash (sign: positive = cash in)
        shares: -5, // pytr: negative shares for a sell
        fees: -1, // pytr: negative for costs
        tax: -2, // pytr: negative for costs
        isin: "DE0007236101",
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({
      events: evs,
      sessionData: "J",
      // TR reports the actual net cash received after fees and tax.
      summary: { cash: [{ currency: "EUR", amount: 497 }] },
    }));

    const result = await syncTrConnection(db, enc, runner, conn);
    // Derived must match TR's reported 497 → diff 0.00 (not +2 from a missing tax subtraction).
    expect(result.reconciliation?.cash).toEqual([
      { currency: "EUR", reported: "497", derived: "497", diff: "0.00" },
    ]);
  });

  it("ignores a malformed lastReconciliation without throwing", async () => {
    const conn = await makeConnection("recon-malformed");
    const db = getDb();
    await db
      .update(trConnections)
      .set({ lastReconciliation: { not: "a reconciliation" } as unknown as object })
      .where(eq(trConnections.id, conn.id));

    const fresh = (await db.select().from(trConnections).where(eq(trConnections.id, conn.id)))[0];
    const runner = runnerWith(async () => ({
      events: [
        {
          id: "tr-recon-1",
          timestamp: "2026-03-01T10:00:00.000Z",
          eventType: "ORDER_EXECUTED",
          amount: -100,
          shares: 1,
          isin: "DE0007236101",
          currency: "EUR",
        },
      ],
      sessionData: "JAR",
    }));
    const result = await syncTrConnection(db, enc, runner, fresh);
    expect(result.status).toBe("connected");
  });

  it("warns when cash-reconciliation drift jumps past the threshold between syncs", async () => {
    const conn = await makeConnection("drift-warn");
    const db = getDb();
    const warns: { ctx: unknown; msg: string }[] = [];
    const log = {
      warn: (ctx: unknown, msg: string) => warns.push({ ctx, msg }),
      info: () => {},
      debug: () => {},
      error: () => {},
    } as unknown as Parameters<typeof syncTrConnection>[4];

    // Sync 1: a single deposit; TR reports a balance €100 higher than derived → diff 100.
    const runner1 = runnerWith(async () => ({
      events: [
        {
          id: "d1",
          timestamp: "2026-03-01T10:00:00.000Z",
          eventType: "PAYMENT_INBOUND",
          amount: 50,
          currency: "EUR",
        },
      ],
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: "150" }] },
    }));
    await syncTrConnection(db, enc, runner1, conn, log);

    // Sync 2: TR now reports €150 higher than the new derived → diff jumps by 100 (> €1).
    const fresh = (await db.select().from(trConnections).where(eq(trConnections.id, conn.id)))[0];
    const runner2 = runnerWith(async () => ({
      events: [
        {
          id: "d1",
          timestamp: "2026-03-01T10:00:00.000Z",
          eventType: "PAYMENT_INBOUND",
          amount: 50,
          currency: "EUR",
        },
        {
          id: "d2",
          timestamp: "2026-03-02T10:00:00.000Z",
          eventType: "PAYMENT_INBOUND",
          amount: 50,
          currency: "EUR",
        },
      ],
      sessionData: "J",
      summary: { cash: [{ currency: "EUR", amount: "300" }] },
    }));
    await syncTrConnection(db, enc, runner2, fresh, log);

    expect(warns.some((w) => w.msg === "tr cash reconciliation drift jumped")).toBe(true);
  });
});
