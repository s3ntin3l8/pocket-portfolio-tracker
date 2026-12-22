import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import {
  trConnections,
  screenshotImports,
  transactions,
  trResolvedEvents,
  documents,
} from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { syncTrConnection } from "../../src/services/pytr/sync.js";
import { PytrAuthError } from "../../src/services/pytr/runner.js";
import {
  enc,
  runnerWith,
  makeTrackingStorage,
  EVENTS,
  draftTxIds,
  makeConnection,
} from "./pytr-sync-helpers.js";

describe("syncTrConnection", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  it("un-imports a confirmed transaction whose source event was cancelled", async () => {
    const conn = await makeConnection("cancel");
    const db = getDb();

    // Simulate a prior confirm: tr-1 already written as a transaction.
    await db.insert(transactions).values({
      portfolioId: conn.portfolioId!,
      type: "deposit",
      currency: "EUR",
      executedAt: new Date("2026-03-01T10:00:00.000Z"),
      source: "pytr",
      externalId: "tr-1",
    });

    // Next sync sees tr-1 flipped to CANCELED.
    const cancelledEvents = EVENTS.map((e) => (e.id === "tr-1" ? { ...e, status: "CANCELED" } : e));
    const result = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: cancelledEvents, sessionData: "JX" })),
      conn,
    );

    expect(result.cancelled).toBe(1);
    const rows = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.externalId, "tr-1")),
      );
    expect(rows).toHaveLength(0);
  });

  it("un-imports BOTH legs of a split 'Dividend correction' event when its source event is cancelled", async () => {
    const conn = await makeConnection("cancel-split");
    const db = getDb();

    // Simulate a prior confirm that had already split into two bookings (see
    // buildReclassificationSplit in mapper.ts): the correction leg keeps externalId = the
    // raw event id unchanged, and the backdated original-portion leg is
    // `${id}:original` — both must be removed if TR later cancels the raw event.
    await db.insert(transactions).values([
      {
        portfolioId: conn.portfolioId!,
        type: "dividend",
        currency: "EUR",
        executedAt: new Date("2026-03-27T10:00:00.000Z"),
        source: "pytr",
        externalId: "corr-evt",
      },
      {
        portfolioId: conn.portfolioId!,
        type: "dividend",
        currency: "EUR",
        executedAt: new Date("2025-01-15T00:00:00.000Z"),
        source: "pytr",
        externalId: "corr-evt:original",
      },
    ]);

    const cancelledEvents = [
      {
        id: "corr-evt",
        timestamp: "2026-03-27T10:00:00.000Z",
        eventType: "SSP_CORPORATE_ACTION_CASH",
        amount: 0.49,
        isin: "US7561091049",
        currency: "EUR",
        status: "CANCELED",
      },
    ];
    const result = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: cancelledEvents, sessionData: "JX" })),
      conn,
    );

    expect(result.cancelled).toBe(2);
    const rows = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.portfolioId, conn.portfolioId!),
          inArray(transactions.externalId, ["corr-evt", "corr-evt:original"]),
        ),
      );
    expect(rows).toHaveLength(0);
  });

  it("cancellation completes even when linked-document cleanup throws (best-effort)", async () => {
    const conn = await makeConnection("cancel-cleanup-throws");
    const db = getDb();

    // Prior confirm: tr-1 written, with a postbox PDF linked to the transaction.
    const [tx] = await db
      .insert(transactions)
      .values({
        portfolioId: conn.portfolioId!,
        type: "deposit",
        currency: "EUR",
        executedAt: new Date("2026-03-01T10:00:00.000Z"),
        source: "pytr",
        externalId: "tr-1",
      })
      .returning({ id: transactions.id });
    await db.insert(documents).values({
      userId: conn.userId,
      transactionId: tx.id,
      storageKey: "receipts/cancel-cleanup-throws.pdf",
      mimeType: "application/pdf",
      source: "pytr",
    });

    // Storage whose delete always throws — cleanup must be isolated so the sync still finishes.
    const storage = makeTrackingStorage();
    (storage as unknown as { delete: unknown }).delete = async () => {
      throw new Error("storage delete failed");
    };

    const cancelledEvents = EVENTS.map((e) => (e.id === "tr-1" ? { ...e, status: "CANCELED" } : e));
    const result = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: cancelledEvents, sessionData: "JX" })),
      conn,
      undefined,
      storage,
    );

    // The cancelled transaction is still removed and the sync reaches a terminal state.
    expect(result.status).toBe("connected");
    expect(result.cancelled).toBe(1);
    const rows = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.externalId, "tr-1")),
      );
    expect(rows).toHaveLength(0);
  });

  it("heals a previously-discarded event when the mapper now maps it to a draft", async () => {
    const conn = await makeConnection("heal-discarded");
    const db = getDb();

    // Simulate the state after a mapper bug was fixed: an event was written to the resolved
    // ledger as "discarded" (e.g. a PAYMENT_INBOUND that was somehow skipped), but with the
    // current mapper it would produce a valid draft.
    const eventId = "heal-disc-1";
    await db.insert(trResolvedEvents).values({
      portfolioId: conn.portfolioId!,
      source: "pytr",
      eventId,
      resolution: "discarded",
    });

    const evs = [
      {
        id: eventId,
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 100,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({ events: evs, sessionData: "J" }));
    const result = await syncTrConnection(db, enc, runner, conn);

    // The discarded entry is evicted and the event is re-staged as a deposit draft.
    expect(result.drafts).toBe(1);
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(
        and(
          eq(trResolvedEvents.portfolioId, conn.portfolioId!),
          eq(trResolvedEvents.eventId, eventId),
        ),
      );
    expect(ledger).toHaveLength(0); // removed from ledger
  });

  it("does not heal a discarded event that the mapper still skips", async () => {
    const conn = await makeConnection("no-heal-skip");
    const db = getDb();

    // CARD_VERIFICATION is always a skip (info) — should stay discarded.
    const eventId = "card-ver-1";
    await db.insert(trResolvedEvents).values({
      portfolioId: conn.portfolioId!,
      source: "pytr",
      eventId,
      resolution: "discarded",
    });

    const evs = [
      {
        id: eventId,
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "CARD_VERIFICATION",
        amount: 0,
        currency: "EUR",
      },
    ];
    const result = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: evs, sessionData: "J" })),
      conn,
    );

    // Not healed — still skipped, still discarded.
    expect(result.drafts).toBe(0);
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(
        and(
          eq(trResolvedEvents.portfolioId, conn.portfolioId!),
          eq(trResolvedEvents.eventId, eventId),
        ),
      );
    expect(ledger).toHaveLength(1);
    expect(ledger[0].resolution).toBe("discarded");
  });

  it("a purposely-deleted confirmed transaction stays gone (durable ledger)", async () => {
    const conn = await makeConnection("durable");
    const db = getDb();
    const evs = [
      {
        id: "tr-1",
        timestamp: "2026-03-01T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 500,
        currency: "EUR",
      },
      {
        id: "tr-2",
        timestamp: "2026-03-02T10:00:00.000Z",
        eventType: "PAYMENT_INBOUND",
        amount: 100,
        currency: "EUR",
      },
    ];
    const runner = runnerWith(async () => ({ events: evs, sessionData: "J" }));

    // tr-1 was already confirmed in a past life.
    await db.insert(transactions).values({
      portfolioId: conn.portfolioId!,
      type: "deposit",
      price: "500",
      currency: "EUR",
      executedAt: new Date("2026-03-01T10:00:00.000Z"),
      source: "pytr",
      externalId: "tr-1",
    });

    // First sync: seeds tr-1 into the ledger, stages only tr-2.
    const r1 = await syncTrConnection(db, enc, runner, conn);
    expect(r1.drafts).toBe(1);
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(eq(trResolvedEvents.portfolioId, conn.portfolioId!));
    expect(ledger.map((l) => l.eventId)).toContain("tr-1");

    // User deletes the tr-1 transaction on purpose.
    await db.delete(transactions).where(eq(transactions.externalId, "tr-1"));

    // Re-sync: tr-1 must NOT reappear (the ledger remembers it); tr-2 already materialized.
    const r2 = await syncTrConnection(db, enc, runner, conn);
    expect(r2.drafts).toBe(0);
    const ids = await draftTxIds(conn.portfolioId!);
    expect(ids).toContain("tr-2");
    expect(ids).not.toContain("tr-1");
  });

  it("marks the connection expired when the session can't be resumed", async () => {
    const conn = await makeConnection("expired");
    const runner = runnerWith(async () => {
      throw new PytrAuthError();
    });

    const result = await syncTrConnection(getDb(), enc, runner, conn);
    expect(result.status).toBe("expired");

    const [updated] = await getDb()
      .select()
      .from(trConnections)
      .where(eq(trConnections.id, conn.id));
    expect(updated.status).toBe("expired");
    expect(updated.lastError).toBeTruthy();
  });

  it("calls the expired hook exactly once when this sync expires the connection", async () => {
    const conn = await makeConnection("expired-hook");
    const onExpired = vi.fn();
    const runner = runnerWith(async () => {
      throw new PytrAuthError();
    });
    await syncTrConnection(getDb(), enc, runner, conn, undefined, undefined, { onExpired });
    expect(onExpired).toHaveBeenCalledTimes(1);

    // An ordinary failure is `error`, not an expired login: no hook.
    const other = await makeConnection("error-no-hook");
    const onExpired2 = vi.fn();
    await syncTrConnection(
      getDb(),
      enc,
      runnerWith(async () => {
        throw new Error("boom");
      }),
      other,
      undefined,
      undefined,
      { onExpired: onExpired2 },
    );
    expect(onExpired2).not.toHaveBeenCalled();
  });

  it("a hook that throws does not fail the sync", async () => {
    const conn = await makeConnection("expired-hook-throws");
    const result = await syncTrConnection(
      getDb(),
      enc,
      runnerWith(async () => {
        throw new PytrAuthError();
      }),
      conn,
      undefined,
      undefined,
      {
        onExpired: async () => {
          throw new Error("push down");
        },
      },
    );
    expect(result.status).toBe("expired");
  });

  it("ignores a malformed collector parsedJson and re-stages from the timeline (self-heal)", async () => {
    const conn = await makeConnection("collector-malformed");
    const db = getDb();

    // A corrupt open collector draft (e.g. a bad write / shape change) must not throw the sync.
    await db.insert(screenshotImports).values({
      userId: conn.userId,
      portfolioId: conn.portfolioId!,
      parser: "pytr",
      status: "draft",
      parsedJson: { drafts: "not-an-array", oops: true } as unknown as object,
    });

    const runner = runnerWith(async () => ({
      events: [
        {
          id: "tr-heal-1",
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
    const result = await syncTrConnection(db, enc, runner, conn);

    expect(result.status).toBe("connected");
    // The event is re-staged fresh rather than throwing on the malformed prior draft.
    expect(result.drafts).toBe(1);
  });
});
