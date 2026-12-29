import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  instruments,
  portfolios,
  trConnections,
  screenshotImports,
  transactions,
  transactionSources,
  trResolvedEvents,
} from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { syncTrConnection } from "../../src/services/pytr/sync.js";
import { runTrSyncSweep } from "../../src/services/scheduler/tr-sync.js";
import { PytrAuthError, PytrError } from "../../src/services/pytr/runner.js";
import { enc, runnerWith, EVENTS, draftTxIds, makeConnection } from "./pytr-sync-helpers.js";

describe("syncTrConnection", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  it("materializes pytr draft transactions and rolls the session forward", async () => {
    const conn = await makeConnection("ok");
    let exportInput: unknown;
    const runner = runnerWith(async (input) => {
      exportInput = input;
      return { events: EVENTS, sessionData: "NEW_JAR" };
    });

    const result = await syncTrConnection(getDb(), enc, runner, conn);

    // The runner is handed decrypted creds + the prior session.
    expect(exportInput).toEqual({
      phone: "+4915112345678",
      pin: "1234",
      sessionData: "OLD_JAR",
    });

    expect(result.status).toBe("connected");
    expect(result.drafts).toBe(2); // two mapped, the MYSTERY event is an error
    expect(result.errors).toBe(1);

    // The two mapped events are now real transactions with status='draft' (not staged in
    // the collector). The MYSTERY event remains an attention error on the anchor import.
    expect(await draftTxIds(conn.portfolioId!)).toEqual(["tr-1", "tr-2"]);
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, result.importId!));
    expect(imp.parser).toBe("pytr");
    expect(imp.status).toBe("draft"); // an unresolved attention error keeps it open
    const parsed = imp.parsedJson as { drafts: unknown[]; errors: { eventId?: string }[] };
    expect(parsed.drafts).toEqual([]); // drafts live in the transactions table now
    expect(parsed.errors.some((e) => e.eventId === "tr-3")).toBe(true);

    // The rolling cookie jar is re-encrypted (extends session life) and timestamped.
    const [updated] = await getDb()
      .select()
      .from(trConnections)
      .where(eq(trConnections.id, conn.id));
    expect(updated.status).toBe("connected");
    expect(updated.lastSyncAt).not.toBeNull();
    expect(enc.decryptString(updated.sessionEnc!)).toBe("NEW_JAR");
  });

  it.each(["portfolioId", "sessionEnc"] as const)(
    "releases the claim when %s is missing",
    async (field) => {
      const conn = await makeConnection(`missing-${field}`);
      const where = eq(trConnections.id, conn.id);
      const [claimed] = await getDb()
        .update(trConnections)
        .set({ syncing: true, [field]: null })
        .where(where)
        .returning();
      const runner = runnerWith(async () => ({ events: [], sessionData: "J" }));

      const result = await syncTrConnection(getDb(), enc, runner, claimed!);

      expect(result.status).toBe("error");
      const [after] = await getDb().select().from(trConnections).where(where);
      expect(after!.syncing).toBe(false);
    },
  );

  it("retries an errored connection on the next sweep and recovers it", async () => {
    const conn = await makeConnection("retry-after-error");
    const db = getDb();
    let calls = 0;
    const runner = runnerWith(async () => {
      if (++calls === 1) throw new Error("timeout");
      return { events: [], sessionData: "J2" };
    });
    const row = async () =>
      (await db.select().from(trConnections).where(eq(trConnections.id, conn.id)))[0]!;

    await syncTrConnection(db, enc, runner, conn);
    expect(await row()).toMatchObject({ status: "error" });
    expect((await row()).lastError).not.toBeNull();

    const picked: string[] = [];
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
    await runTrSyncSweep({
      db,
      log,
      sync: async (c) => {
        // The sweep sees every syncable row in this file's database; run only ours.
        if (c.id !== conn.id) return { status: "connected" };
        picked.push(c.id);
        expect(c.syncing).toBe(true);
        return syncTrConnection(db, enc, runner, c);
      },
    });

    expect(picked).toEqual([conn.id]);
    expect(await row()).toMatchObject({ status: "connected", lastError: null, syncing: false });
  });

  it("keeps a repeatedly failing connection in error, and expires it on an auth failure", async () => {
    const conn = await makeConnection("error-then-auth");
    const db = getDb();
    const onExpired = vi.fn();
    const failWith = async (err: Error) => {
      const [current] = await db.select().from(trConnections).where(eq(trConnections.id, conn.id));
      const runner = runnerWith(async () => {
        throw err;
      });
      await syncTrConnection(db, enc, runner, current!, undefined, undefined, { onExpired });
      const [after] = await db.select().from(trConnections).where(eq(trConnections.id, conn.id));
      return after!;
    };

    const first = await failWith(new Error("first"));
    const second = await failWith(new PytrError("second"));
    expect(second.status).toBe("error");
    expect(second.lastError).not.toBeNull();
    expect(second.lastError).not.toBe(first.lastError);
    expect(first.status).toBe("error");
    expect(onExpired).not.toHaveBeenCalled();

    expect((await failWith(new PytrAuthError("login expired"))).status).toBe("expired");
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it("materializes only new events across syncs (idempotent, one stable anchor)", async () => {
    const conn = await makeConnection("collector");
    const db = getDb();

    // First sync materializes the two mappable events as draft transactions.
    const first = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: EVENTS, sessionData: "J1" })),
      conn,
    );
    expect(first.drafts).toBe(2);

    // Re-sync with the identical timeline → nothing new (already materialized), same anchor.
    const again = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: EVENTS, sessionData: "J2" })),
      conn,
    );
    expect(again.drafts).toBe(0);
    expect(again.importId).toBe(first.importId);

    // A genuinely new event materializes against the same anchor.
    const withNew = [
      ...EVENTS,
      {
        id: "tr-4",
        timestamp: "2026-03-04T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 250,
        currency: "EUR",
      },
    ];
    const third = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: withNew, sessionData: "J3" })),
      conn,
    );
    expect(third.drafts).toBe(1);
    expect(third.importId).toBe(first.importId);

    // The accumulated set lives in the transactions table as draft rows (no duplicates).
    expect(await draftTxIds(conn.portfolioId!)).toEqual(["tr-1", "tr-2", "tr-4"]);
  });

  it("lists an unparseable event once however often it is synced", async () => {
    const conn = await makeConnection("unparseable");
    const events = [
      { id: "bad-1", timestamp: "2026-03-01T10:00:00.000Z", eventType: null, amount: 0 },
    ];
    const sync = () =>
      syncTrConnection(
        getDb(),
        enc,
        runnerWith(async () => ({ events, sessionData: "J" })),
        conn,
      );

    const first = await sync();
    await sync();

    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, first.importId!));
    expect((imp.parsedJson as { errors: unknown[] }).errors).toEqual([
      expect.objectContaining({ eventId: "bad-1", code: "unparseable_event" }),
    ]);
  });

  it("drops stored id-less errors once a fresh export is mapped", async () => {
    const conn = await makeConnection("leftover");
    const stale = {
      line: 0,
      message: "unparseable event: Expected string",
      severity: "attention",
      code: "unparseable_event",
    };
    const [seeded] = await getDb()
      .insert(screenshotImports)
      .values({
        userId: conn.userId,
        portfolioId: conn.portfolioId,
        parser: "pytr",
        parsedJson: { drafts: [], errors: [stale, stale, stale] },
        status: "draft",
      })
      .returning();

    await syncTrConnection(
      getDb(),
      enc,
      runnerWith(async () => ({ events: [], sessionData: "J" })),
      conn,
    );

    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, seeded.id));
    expect((imp.parsedJson as { errors: unknown[] }).errors).toEqual([]);
    expect(imp.status).toBe("confirmed");
  });

  it("syncs CARD_OCT cashback as a draft deposit and does not duplicate it on re-sync", async () => {
    const conn = await makeConnection("card-oct");
    const db = getDb();
    const events = [
      {
        id: "oct-1",
        timestamp: "2026-03-05T10:00:00.000Z",
        eventType: "CARD_OCT",
        amount: 0.35,
        currency: "EUR",
        title: "VisaBonus-Cashback",
      },
    ];
    const first = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events, sessionData: "J1" })),
      conn,
    );
    expect(first.drafts).toBe(1);
    expect(first.errors).toBe(0);
    await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events, sessionData: "J2" })),
      conn,
    );
    const rows = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.externalId, "oct-1")),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "draft", type: "deposit" });
  });

  it("self-heals a staged error once a transiently-failed detail recovers", async () => {
    const conn = await makeConnection("self-heal");
    const db = getDb();

    // Sync 1: a trade whose detail fetch failed → no share count → an attention error.
    const thin = [
      {
        id: "heal-1",
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "ORDER_EXECUTED",
        amount: -1000,
        isin: "DE0007236101",
        currency: "EUR",
      },
    ];
    const first = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: thin, sessionData: "J1" })),
      conn,
    );
    expect(first.drafts).toBe(0);
    expect(first.errors).toBe(1);

    // Sync 2: TR's detail now resolves, so the same event arrives with its share count.
    const full = [{ ...thin[0], shares: 10 }];
    const second = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: full, sessionData: "J2" })),
      conn,
    );

    // The staged error was re-derived into a proper draft transaction — not kept as an error.
    expect(second.drafts).toBe(1);
    expect(await draftTxIds(conn.portfolioId!)).toEqual(["heal-1"]);
    // The error cleared, so the anchor import no longer holds heal-1 (and, with no remaining
    // attention errors, is closed to status='confirmed').
    const [imp] = await db
      .select()
      .from(screenshotImports)
      .where(
        and(
          eq(screenshotImports.portfolioId, conn.portfolioId!),
          eq(screenshotImports.parser, "pytr"),
        ),
      );
    const parsed = imp.parsedJson as { drafts: unknown[]; errors: { eventId?: string }[] };
    expect(parsed.errors.some((e) => e.eventId === "heal-1")).toBe(false);
  });

  it("collapses a synced trade into an existing cross-source (PDF) row — one row, not two", async () => {
    const conn = await makeConnection("cross-source");
    const db = getDb();
    const runner = runnerWith(async () => ({ events: EVENTS, sessionData: "J1" }));

    // First sync materializes tr-1 (a buy) as a draft transaction — capture its real
    // instrument/qty/price so the simulated PDF row matches it exactly.
    await syncTrConnection(db, enc, runner, conn);
    const [draftBuy] = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.externalId, "tr-1")),
      );
    expect(draftBuy).toBeDefined();

    // Simulate the same trade having been imported earlier via a TR settlement PDF:
    // delete the pytr draft and re-insert the identical trade as a confirmed source='pdf' row.
    await db.delete(transactions).where(eq(transactions.id, draftBuy.id));
    await db.insert(transactions).values({
      portfolioId: conn.portfolioId!,
      instrumentId: draftBuy.instrumentId,
      type: draftBuy.type,
      quantity: draftBuy.quantity,
      price: draftBuy.price,
      fees: draftBuy.fees,
      currency: draftBuy.currency,
      executedAt: draftBuy.executedAt,
      source: "pdf",
      externalId: "pdf-tr-1",
      status: "normal",
    });

    // Re-sync: tr-1 must collapse into the PDF row (cross-source match), NOT create a 2nd row.
    await syncTrConnection(db, enc, runner, conn);
    const buys = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.portfolioId, conn.portfolioId!),
          eq(transactions.instrumentId, draftBuy.instrumentId!),
        ),
      );
    expect(buys).toHaveLength(1);
    expect(buys[0].source).toBe("pdf");
    // And the synced event is recorded resolved so it won't be re-processed next sync.
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(
        and(
          eq(trResolvedEvents.portfolioId, conn.portfolioId!),
          eq(trResolvedEvents.eventId, "tr-1"),
        ),
      );
    expect(ledger).toHaveLength(1);
  });

  it.each([
    ["confirmed", "DE000BASF111"],
    ["deleted", "DE000BAY0017"],
  ] as const)(
    "holds back only the look-alike buy and retries it after the pending row is %s",
    async (disposition, isin) => {
      const conn = await makeConnection(`pending-${disposition}`);
      const db = getDb();
      const portfolioId = conn.portfolioId!;
      const [instrument] = await db
        .insert(instruments)
        .values({
          isin,
          symbol: isin,
          name: isin,
          market: "XETRA",
          assetClass: "equity",
          currency: "EUR",
        })
        .returning();
      const [pending] = await db
        .insert(transactions)
        .values({
          portfolioId,
          instrumentId: instrument.id,
          type: "buy",
          quantity: "10",
          price: "100",
          currency: "EUR",
          executedAt: new Date("2026-03-01T10:00:00.000Z"),
          source: "csv",
          status: "draft",
          externalId: "csv-buy",
        })
        .returning();
      const events = [
        { ...EVENTS[0], isin, id: "buy", timestamp: "2026-03-02T10:00:00.000Z", amount: -1001 },
        { ...EVENTS[0], isin, id: "dividend", eventType: "SSP_CORPORATE_ACTION_CASH", amount: 5 },
        { ...EVENTS[1], id: "deposit" },
      ];
      const rows = () =>
        db.select().from(transactions).where(eq(transactions.portfolioId, portfolioId));
      const anchors = () =>
        db
          .select()
          .from(screenshotImports)
          .where(
            and(
              eq(screenshotImports.portfolioId, portfolioId),
              eq(screenshotImports.parser, "pytr"),
            ),
          );
      const ledger = () =>
        db.select().from(trResolvedEvents).where(eq(trResolvedEvents.portfolioId, portfolioId));
      const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const runner = runnerWith(async () => ({ events, sessionData: "J" }));
      const sync = () => syncTrConnection(db, enc, runner, conn, log as never);

      const first = await sync();
      expect(first).toMatchObject({ status: "connected", drafts: 2, heldBack: 1, errors: 0 });
      expect(log.warn).toHaveBeenCalledWith(
        { connectionId: conn.id, heldBack: 1 },
        expect.any(String),
      );
      const firstRows = await rows();
      expect(firstRows).toHaveLength(3);
      expect(firstRows).toEqual(
        expect.arrayContaining([
          pending,
          expect.objectContaining({
            externalId: "dividend",
            type: "dividend",
            status: "draft",
            importId: first.importId,
          }),
          expect.objectContaining({
            externalId: "deposit",
            type: "deposit",
            status: "draft",
            importId: first.importId,
          }),
        ]),
      );
      expect(await ledger()).toEqual([]);
      expect(
        await db
          .select()
          .from(transactionSources)
          .where(eq(transactionSources.transactionId, pending.id)),
      ).toEqual([]);

      // Only the held-back buy is new on the second run, so there is no new anchor.
      const second = await sync();
      expect(second).toMatchObject({ drafts: 0, heldBack: 1, errors: 0 });
      expect(second.importId).toBeUndefined();
      expect(await anchors()).toMatchObject([{ id: first.importId }]);
      expect(await ledger()).toEqual([]);

      if (disposition === "confirmed") {
        await db
          .update(transactions)
          .set({ status: "normal" })
          .where(eq(transactions.id, pending.id));
        const third = await sync();
        expect(third).toMatchObject({ drafts: 0, heldBack: 0 });
        expect((await rows()).filter((row) => row.type === "buy")).toMatchObject([
          { id: pending.id, status: "normal", source: "csv" },
        ]);
        expect(await ledger()).toMatchObject([
          { source: "pytr", eventId: "buy", resolution: "confirmed" },
        ]);
        expect(await anchors()).toHaveLength(2); // the enrichment has provenance
      } else {
        await db.delete(transactions).where(eq(transactions.id, pending.id));
        expect(await sync()).toMatchObject({ drafts: 1, heldBack: 0 });
        expect((await rows()).filter((row) => row.type === "buy")).toMatchObject([
          { externalId: "buy", status: "draft", source: "pytr" },
        ]);
        expect(await ledger()).toEqual([]);
      }
    },
  );

  it("stages a second look-alike event of the same broker instead of merging it", async () => {
    const conn = await makeConnection("same-broker");
    const db = getDb();
    const sync = (events: typeof EVENTS) =>
      syncTrConnection(
        db,
        enc,
        runnerWith(async () => ({ events, sessionData: "J" })),
        conn,
      );
    const byExtId = (id: string) =>
      db
        .select()
        .from(transactions)
        .where(
          and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.externalId, id)),
        );

    await sync([EVENTS[0]]);
    await db
      .update(transactions)
      .set({ status: "normal" })
      .where(eq(transactions.portfolioId, conn.portfolioId!));
    const [first] = await byExtId("tr-1");

    // Same ISIN and quantity, price 0.1 % higher, next day, its own event id.
    const second = {
      ...EVENTS[0],
      id: "tr-1b",
      timestamp: "2026-03-02T10:00:00.000Z",
      amount: -1001,
    };
    await sync([EVENTS[0], second]);

    expect(await byExtId("tr-1")).toEqual([first]);
    expect(await byExtId("tr-1b")).toMatchObject([{ status: "draft", type: "buy" }]);
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(
        and(
          eq(trResolvedEvents.portfolioId, conn.portfolioId!),
          eq(trResolvedEvents.eventId, "tr-1b"),
        ),
      );
    expect(ledger).toHaveLength(0);
  });

  // Boundary events shared by the two cash-boundary tests (#326): a trade, a deposit, card
  // spending, and an unknown event type.
  const BOUNDARY_EVENTS = [
    {
      id: "b-trade",
      timestamp: "2026-03-01T10:00:00.000Z",
      eventType: "ORDER_EXECUTED",
      amount: -1000,
      shares: 10,
      isin: "DE0007236101",
      currency: "EUR",
    },
    {
      id: "b-dep",
      timestamp: "2026-03-02T10:00:00.000Z",
      eventType: "PAYMENT_INBOUND",
      amount: 100,
      currency: "EUR",
    },
    {
      id: "b-card",
      timestamp: "2026-03-03T10:00:00.000Z",
      eventType: "CARD_TRANSACTION",
      amount: -12.5,
      currency: "EUR",
    },
    {
      id: "b-unknown",
      timestamp: "2026-03-04T10:00:00.000Z",
      eventType: "MYSTERY",
      amount: 1,
      currency: "EUR",
    },
  ];

  it("cash-inside portfolio imports everything incl. deposits and card spending (#326)", async () => {
    const conn = await makeConnection("cash-inside", true);
    const db = getDb();
    const runner = runnerWith(async () => ({ events: BOUNDARY_EVENTS, sessionData: "J" }));

    const r = await syncTrConnection(db, enc, runner, conn);
    // trade + deposit + card all materialized; the unknown MYSTERY surfaces as an error.
    expect(r.drafts).toBe(3);
    expect(r.errors).toBe(1);

    expect(await draftTxIds(conn.portfolioId!)).toEqual(["b-card", "b-dep", "b-trade"]);
  });

  it("cash-outside portfolio imports the cash movements too — the boundary decides what is counted, not what is imported (#326)", async () => {
    const conn = await makeConnection("cash-outside", false);
    const db = getDb();
    const runner = runnerWith(async () => ({ events: BOUNDARY_EVENTS, sessionData: "J" }));

    const r = await syncTrConnection(db, enc, runner, conn);
    // The deposit and the card spend are imported like every other event: the portfolio's
    // `cashCounted` boundary decides whether they are *counted* and *shown*, both read-time
    // decisions over the stored rows. Dropping them here would lose the data the user needs
    // when they flip the portfolio, and would understate the deposit-interest base.
    expect(r.drafts).toBe(3);
    expect(r.errors).toBe(1);

    expect(await draftTxIds(conn.portfolioId!)).toEqual(["b-card", "b-dep", "b-trade"]);
    // The unknown MYSTERY event still surfaces as an attention error on the anchor.
    const [anchor] = await db
      .select()
      .from(screenshotImports)
      .where(
        and(
          eq(screenshotImports.portfolioId, conn.portfolioId!),
          eq(screenshotImports.status, "draft"),
        ),
      );
    const parsed = anchor.parsedJson as { errors: { eventId?: string }[] };
    expect(parsed.errors.some((e) => e.eventId === "b-unknown")).toBe(true);
    expect(parsed.errors.some((e) => e.eventId === "b-dep" || e.eventId === "b-card")).toBe(false);
  });

  it("keeps the imported cash movements when the portfolio flips to cash-inside (#326)", async () => {
    const conn = await makeConnection("cash-flip", false);
    const db = getDb();
    const runner = runnerWith(async () => ({ events: BOUNDARY_EVENTS, sessionData: "J" }));

    // The cash movements are imported on the first sync, whatever the boundary is.
    const r1 = await syncTrConnection(db, enc, runner, conn);
    expect(r1.drafts).toBe(3);

    // Flipping the boundary changes what is *counted* and *shown*, not what is stored — so
    // there is nothing left to stage.
    await db
      .update(portfolios)
      .set({ cashCounted: true })
      .where(eq(portfolios.id, conn.portfolioId!));
    const r2 = await syncTrConnection(db, enc, runner, conn);
    expect(r2.drafts).toBe(0);

    expect(await draftTxIds(conn.portfolioId!)).toEqual(["b-card", "b-dep", "b-trade"]);
  });
});
