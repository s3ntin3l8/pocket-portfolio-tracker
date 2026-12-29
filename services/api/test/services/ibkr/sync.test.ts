import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import crypto from "node:crypto";
import {
  ibkrConnections,
  instruments,
  portfolios,
  screenshotImports,
  transactions,
  transactionSources,
  trResolvedEvents,
  users,
} from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../../src/db/client.js";
import { EncryptionService } from "../../../src/services/encryption.js";
import { syncIbkrConnection } from "../../../src/services/ibkr/sync.js";
import { runIbkrSyncSweep } from "../../../src/services/scheduler/ibkr-sync.js";
import type { IbkrFlexClient } from "../../../src/services/ibkr/flex-client.js";
import { IbkrFlexError } from "../../../src/services/ibkr/flex-client.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = join(__dirname, "../../fixtures/ibkr");
const ACTIVITY_XML = readFileSync(join(FIXTURE_DIR, "activity.xml"), "utf8");
const OPENING_EMPTY_XML = readFileSync(join(FIXTURE_DIR, "activity-opening-empty.xml"), "utf8");

const enc = new EncryptionService({ key: crypto.randomBytes(32).toString("base64url") });

function mockFlex(xml = ACTIVITY_XML): IbkrFlexClient {
  return { fetchFlexStatement: async () => xml };
}

function failingFlex(code: "expired" | "error" = "error"): IbkrFlexClient {
  return {
    fetchFlexStatement: async () => {
      throw new IbkrFlexError(code, "mock error");
    },
  };
}

async function makeConnection(
  suffix: string,
  opts: { baseCurrency?: string; cashCounted?: boolean } = {},
) {
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({ authSub: `ibkr-sync|${suffix}`, email: `${suffix}@ibkr.test` })
    .returning();
  const [portfolio] = await db
    .insert(portfolios)
    .values({
      userId: user.id,
      name: "IBKR",
      baseCurrency: opts.baseCurrency ?? "USD",
      cashCounted: opts.cashCounted ?? false,
    })
    .returning();
  const [conn] = await db
    .insert(ibkrConnections)
    .values({
      userId: user.id,
      portfolioId: portfolio.id,
      tokenEnc: enc.encryptString("FLEX_TOKEN"),
      queryId: "12345",
      status: "connected",
    })
    .returning();
  return { user, portfolio, conn };
}

async function seedPendingBuy(portfolioId: string, symbol: string) {
  const db = getDb();
  const [instrument] = await db
    .insert(instruments)
    .values({ symbol, name: symbol, market: "XETRA", assetClass: "equity", currency: "USD" })
    .returning();
  await db.insert(transactions).values({
    portfolioId,
    instrumentId: instrument.id,
    type: "buy",
    quantity: "10",
    price: "100",
    currency: "USD",
    executedAt: new Date("2024-02-15"),
    source: "csv",
    status: "draft",
    externalId: "csv-buy",
  });
  return `<Trade assetCategory="STK" symbol="${symbol}" tradeID="1001" tradeDate="2024-02-15" currency="USD" quantity="10" tradePrice="100" buySell="BUY" />`;
}

function flexTrades(...trades: string[]) {
  return mockFlex(
    `<FlexQueryResponse><FlexStatements><FlexStatement accountId="U1234567"><Trades>${trades.join("")}</Trades></FlexStatement></FlexStatements></FlexQueryResponse>`,
  );
}

beforeAll(async () => {
  await ensureDb(); // uses the unique tmpDir DATABASE_URL set by setup.ts
});

afterAll(async () => {
  await closeDb();
});

describe("syncIbkrConnection", () => {
  it("creates a collector draft with 8 items from the activity fixture", async () => {
    // Cash-inclusive: the fixture's 2 cash-summary rows are part of the mapping.
    const { conn } = await makeConnection("t1", { cashCounted: true });
    const result = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    expect(result.status).toBe("connected");
    expect(result.drafts).toBe(8);
    expect(result.errors).toBe(0);
    expect(result.importId).toBeDefined();
  });

  it("stages only the stock trade of a statement that also has a currency conversion", async () => {
    const { conn, portfolio } = await makeConnection("t-fx");
    const trade = (symbol: string, category: string, id: string) =>
      `<Trade assetCategory="${category}" symbol="${symbol}" tradeID="${id}" ` +
      `tradeDate="2024-02-15" currency="USD" quantity="-5000" tradePrice="1.08" ` +
      `ibCommission="0" buySell="SELL" />`;
    const xml =
      `<FlexQueryResponse><FlexStatements><FlexStatement accountId="U1"><Trades>` +
      trade("FXSTOCK", "STK", "FX-1") +
      trade("EUR.USD", "CASH", "FX-2") +
      `</Trades></FlexStatement></FlexStatements></FlexQueryResponse>`;

    const result = await syncIbkrConnection(getDb(), enc, mockFlex(xml), conn);
    expect(result).toMatchObject({ drafts: 1, errors: 0 });

    const rows = await getDb()
      .select()
      .from(transactions)
      .where(eq(transactions.portfolioId, portfolio.id));
    expect(rows).toHaveLength(1);
    const pair = await getDb().select().from(instruments).where(eq(instruments.symbol, "EUR.USD"));
    expect(pair).toHaveLength(0);
  });

  it("stages a withholding row without a dividend once", async () => {
    const { conn, portfolio } = await makeConnection("t-wht");
    const xml =
      `<FlexQueryResponse><FlexStatements><FlexStatement accountId="U1"><CashTransactions>` +
      `<CashTransaction assetCategory="STK" symbol="WHT" isin="US0000000002" currency="USD" ` +
      `amount="-15" dateTime="2024-05-16" type="Withholding Tax" transactionID="wht-1" />` +
      `</CashTransactions><CashReport><CashReportCurrency currency="USD" endingCash="-15" />` +
      `</CashReport></FlexStatement></FlexStatements></FlexQueryResponse>`;
    const rows = () =>
      getDb().select().from(transactions).where(eq(transactions.portfolioId, portfolio.id));

    const first = await syncIbkrConnection(getDb(), enc, mockFlex(xml), conn);
    expect(first).toMatchObject({ drafts: 1, errors: 0 });
    const cash = [{ currency: "USD", reported: "-15.00", derived: "-15.00", diff: "0.00" }];
    expect(first.reconciliation?.cash).toEqual(cash);
    const [draft] = await rows();
    expect(draft).toMatchObject({ type: "tax", status: "draft", externalId: "ibkr:cash:wht-1" });
    expect(Number(draft!.price)).toBe(15);

    const second = await syncIbkrConnection(getDb(), enc, mockFlex(xml), conn);
    expect(second.drafts).toBe(0);
    expect(second.reconciliation?.cash).toEqual(cash);
    expect(await rows()).toHaveLength(1);
  });

  it("does not re-materialize events already in the table", async () => {
    const { conn } = await makeConnection("t2", { cashCounted: true });

    // First sync materializes 8 draft transactions.
    const r1 = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    expect(r1.drafts).toBe(8);

    // Second sync — every event already has a transaction row, so nothing new is created
    // (the externalId set absorbs them; no dependence on the resolved ledger).
    const r2 = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    expect(r2.drafts).toBe(0);
  });

  it("a cash-outside portfolio imports the cash summary rows too (issue #326)", async () => {
    // The same fixture, but into an invest-only portfolio: the 2 cash-summary rows are
    // imported like every other row — the boundary decides what is *counted* and *shown*,
    // not what is stored.
    const { conn } = await makeConnection("t2b");
    const result = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    expect(result.drafts).toBe(8);
  });

  it("sets connection to expired when flex client throws IbkrFlexError(expired)", async () => {
    const { conn } = await makeConnection("t3");
    const result = await syncIbkrConnection(getDb(), enc, failingFlex("expired"), conn);
    expect(result.status).toBe("expired");

    const [updated] = await getDb()
      .select()
      .from(ibkrConnections)
      .where(eq(ibkrConnections.id, conn.id));
    expect(updated!.status).toBe("expired");
  });

  it("sets connection to error when flex client throws IbkrFlexError(error)", async () => {
    const { conn } = await makeConnection("t4");
    const result = await syncIbkrConnection(getDb(), enc, failingFlex("error"), conn);
    expect(result.status).toBe("error");
  });

  it("retries an errored connection on the next sweep and recovers it", async () => {
    const { conn } = await makeConnection("t4-retry");
    const db = getDb();
    let calls = 0;
    const flex: IbkrFlexClient = {
      fetchFlexStatement: async () => {
        if (++calls === 1) throw new IbkrFlexError("error", "statement not ready");
        return ACTIVITY_XML;
      },
    };
    const row = async () =>
      (await db.select().from(ibkrConnections).where(eq(ibkrConnections.id, conn.id)))[0]!;

    await syncIbkrConnection(db, enc, flex, conn);
    expect(await row()).toMatchObject({ status: "error" });
    expect((await row()).lastError).not.toBeNull();

    const picked: string[] = [];
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
    await runIbkrSyncSweep({
      db,
      log,
      sync: async (c) => {
        // The sweep sees every syncable row in this file's database; run only ours.
        if (c.id !== conn.id) return { status: "connected" };
        picked.push(c.id);
        return syncIbkrConnection(db, enc, flex, c);
      },
    });

    expect(picked).toEqual([conn.id]);
    expect(await row()).toMatchObject({ status: "connected", lastError: null });
  });

  it("keeps an errored connection in error when it fails again, and expires it on auth", async () => {
    const { conn } = await makeConnection("t4-again");
    const row = async () =>
      (await getDb().select().from(ibkrConnections).where(eq(ibkrConnections.id, conn.id)))[0]!;

    await syncIbkrConnection(getDb(), enc, failingFlex("error"), conn);
    const first = await row();
    // Overwrite the stored message so the second failure has to write its own.
    await getDb()
      .update(ibkrConnections)
      .set({ lastError: "stale" })
      .where(eq(ibkrConnections.id, conn.id));
    await syncIbkrConnection(getDb(), enc, failingFlex("error"), await row());
    expect(await row()).toMatchObject({ status: "error", lastError: first.lastError });
    await syncIbkrConnection(getDb(), enc, failingFlex("expired"), await row());
    expect(await row()).toMatchObject({ status: "expired" });
  });

  it("returns error when connection has no portfolioId", async () => {
    const { conn } = await makeConnection("t5");
    const where = eq(ibkrConnections.id, conn.id);
    await getDb().update(ibkrConnections).set({ syncing: true, portfolioId: null }).where(where);
    const result = await syncIbkrConnection(getDb(), enc, mockFlex(), {
      ...conn,
      portfolioId: null,
    });
    expect(result.status).toBe("error");
    const [after] = await getDb().select().from(ibkrConnections).where(where);
    expect(after!.syncing).toBe(false);
  });

  it("includes cash reconciliation (CashReport has USD and EUR entries)", async () => {
    const { conn } = await makeConnection("t6");
    const result = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    expect(result.reconciliation).toBeDefined();
    expect(result.reconciliation!.cash.length).toBeGreaterThan(0);
  });

  it("updates flexAccountId from the Flex statement (U1234567 in fixture)", async () => {
    const { conn } = await makeConnection("t7");
    await syncIbkrConnection(getDb(), enc, mockFlex(), conn);
    const [updated] = await getDb()
      .select()
      .from(ibkrConnections)
      .where(eq(ibkrConnections.id, conn.id));
    expect(updated!.flexAccountId).toBe("U1234567");
  });

  it("books a standing/opening cash balance from a BASE_SUMMARY-only CashReport", async () => {
    const { conn } = await makeConnection("t9", { baseCurrency: "EUR", cashCounted: true });
    const result = await syncIbkrConnection(getDb(), enc, mockFlex(OPENING_EMPTY_XML), conn);

    // Exactly one opening-balance deposit draft transaction, no errors.
    expect(result.drafts).toBe(1);
    expect(result.errors).toBe(0);
    const draftRows = await getDb()
      .select({ externalId: transactions.externalId, type: transactions.type })
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.status, "draft")),
      );
    expect(draftRows).toHaveLength(1);
    expect(draftRows[0]!.externalId).toBe("ibkr:opening:U6794520:EUR");
    expect(draftRows[0]!.type).toBe("deposit");

    // Reconciliation reports the real currency and matches (diff 0.00), never BASE_SUMMARY.
    expect(result.reconciliation!.cash).toHaveLength(1);
    const row = result.reconciliation!.cash[0]!;
    expect(row.currency).toBe("EUR");
    expect(row.diff).toBe("0.00");
  });

  it("tags materialized transaction_sources rows sourceType='ibkr' (not 'pytr')", async () => {
    const { conn } = await makeConnection("t11", { baseCurrency: "EUR", cashCounted: true });
    await syncIbkrConnection(getDb(), enc, mockFlex(OPENING_EMPTY_XML), conn);

    const [draftTx] = await getDb()
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(eq(transactions.portfolioId, conn.portfolioId!), eq(transactions.status, "draft")),
      );
    expect(draftTx).toBeDefined();

    const sourceRows = await getDb()
      .select({ sourceType: transactionSources.sourceType })
      .from(transactionSources)
      .where(eq(transactionSources.transactionId, draftTx!.id));
    expect(sourceRows).toHaveLength(1);
    expect(sourceRows[0]!.sourceType).toBe("ibkr");
  });

  it("books the opening balance only once across repeated syncs", async () => {
    const { conn, portfolio } = await makeConnection("t10", {
      baseCurrency: "EUR",
      cashCounted: true,
    });
    const r1 = await syncIbkrConnection(getDb(), enc, mockFlex(OPENING_EMPTY_XML), conn);
    expect(r1.drafts).toBe(1);

    // Resolve the opening draft (simulating the user confirming it).
    await getDb()
      .insert(trResolvedEvents)
      .values({
        portfolioId: portfolio.id,
        source: "ibkr",
        eventId: "ibkr:opening:U6794520:EUR",
        resolution: "confirmed",
      })
      .onConflictDoNothing();

    // Second sync — opening already resolved, nothing new staged, recon still matches.
    const r2 = await syncIbkrConnection(getDb(), enc, mockFlex(OPENING_EMPTY_XML), conn);
    expect(r2.drafts).toBe(0);
    expect(r2.reconciliation!.cash[0]!.diff).toBe("0.00");
  });

  it("stages a second look-alike trade of the same broker instead of merging it", async () => {
    const { conn, portfolio } = await makeConnection("same-broker");
    const db = getDb();
    const trade = (tradeID: string, date: string, price: string) =>
      `<Trade assetCategory="STK" symbol="AAPL" description="APPLE INC" isin="US0378331005" conid="265598" tradeID="${tradeID}" tradeDate="${date}" currency="USD" quantity="10" tradePrice="${price}" ibCommission="-0.35" ibCommissionCurrency="USD" taxes="0" buySell="BUY" openCloseIndicator="O" levelOfDetail="EXECUTION" />`;
    const statement = (...trades: string[]) =>
      mockFlex(
        `<FlexQueryResponse><FlexStatements count="1"><FlexStatement accountId="U1234567"><Trades>${trades.join("")}</Trades></FlexStatement></FlexStatements></FlexQueryResponse>`,
      );
    const rows = () =>
      db
        .select()
        .from(transactions)
        .where(eq(transactions.portfolioId, portfolio.id))
        .orderBy(transactions.executedAt);
    const first = trade("1001", "2024-02-15", "100.00");

    await syncIbkrConnection(db, enc, statement(first), conn);
    await db
      .update(transactions)
      .set({ status: "normal" })
      .where(eq(transactions.portfolioId, portfolio.id));
    const [confirmed] = await rows();

    await syncIbkrConnection(
      db,
      enc,
      statement(first, trade("1002", "2024-02-16", "100.10")),
      conn,
    );

    const after = await rows();
    expect(after).toHaveLength(2);
    expect(after[0]).toEqual(confirmed);
    expect(after[1]).toMatchObject({ status: "draft", type: "buy" });
    expect(after[1]!.externalId).toContain("1002");
    const ledger = await db
      .select()
      .from(trResolvedEvents)
      .where(eq(trResolvedEvents.portfolioId, portfolio.id));
    expect(ledger.map((r) => r.eventId)).not.toContain(after[1]!.externalId);
  });

  it("holds back a pending match and stages the other trade", async () => {
    const { conn, portfolio } = await makeConnection("mixed-pending");
    const db = getDb();
    const pending = await seedPendingBuy(portfolio.id, "PENDINGMIXED");
    const unrelated =
      '<Trade assetCategory="STK" symbol="OTHERSTOCK" tradeID="1002" tradeDate="2024-02-15" currency="USD" quantity="3" tradePrice="50" buySell="BUY" />';
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

    const result = await syncIbkrConnection(
      db,
      enc,
      flexTrades(pending, unrelated),
      conn,
      log as never,
    );

    expect(result).toMatchObject({ status: "connected", drafts: 1, heldBack: 1, errors: 0 });
    expect(log.warn).toHaveBeenCalledWith(
      { connectionId: conn.id, heldBack: 1 },
      expect.any(String),
    );
    const rows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.portfolioId, portfolio.id));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ externalId: "csv-buy", status: "draft" }),
        expect.objectContaining({
          externalId: "ibkr:trade:1002",
          status: "draft",
          importId: result.importId,
        }),
      ]),
    );
    expect(
      await db
        .select()
        .from(trResolvedEvents)
        .where(eq(trResolvedEvents.portfolioId, portfolio.id)),
    ).toEqual([]);
  });

  it("removes a new empty sync anchor and preserves a pre-existing anchor", async () => {
    const { conn, portfolio, user } = await makeConnection("empty-pending");
    const db = getDb();
    const pending = await seedPendingBuy(portfolio.id, "PENDINGONLY");
    const sync = () => syncIbkrConnection(db, enc, flexTrades(pending), conn);
    const anchors = () =>
      db.select().from(screenshotImports).where(eq(screenshotImports.portfolioId, portfolio.id));

    const first = await sync();
    expect(first).toMatchObject({ drafts: 0, heldBack: 1, errors: 0 });
    expect(first.importId).toBeUndefined();
    expect(await anchors()).toEqual([]);

    const [existing] = await db
      .insert(screenshotImports)
      .values({
        userId: user.id,
        portfolioId: portfolio.id,
        parser: "ibkr",
        status: "draft",
        parsedJson: { drafts: [], errors: [] },
      })
      .returning();
    expect(await sync()).toMatchObject({
      importId: existing.id,
      drafts: 0,
      heldBack: 1,
      errors: 0,
    });
    expect(await anchors()).toMatchObject([{ id: existing.id }]);
  });

  it("uses source='ibkr' in resolved-events ledger (not pytr)", async () => {
    const { conn, portfolio } = await makeConnection("t8");
    const r1 = await syncIbkrConnection(getDb(), enc, mockFlex(), conn);

    // Resolve one event.
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, r1.importId!));
    const parsed = imp!.parsedJson as { drafts: { externalId?: string | null }[] };
    const firstId = parsed.drafts[0]?.externalId ?? "";
    await getDb()
      .insert(trResolvedEvents)
      .values({
        portfolioId: portfolio.id,
        source: "ibkr",
        eventId: firstId,
        resolution: "confirmed",
      })
      .onConflictDoNothing();

    // Verify source='ibkr' row exists.
    const rows = await getDb()
      .select()
      .from(trResolvedEvents)
      .where(
        and(eq(trResolvedEvents.portfolioId, portfolio.id), eq(trResolvedEvents.source, "ibkr")),
      );
    expect(rows.length).toBeGreaterThan(0);

    // Verify source='pytr' row does NOT exist for this portfolio.
    const pytrRows = await getDb()
      .select()
      .from(trResolvedEvents)
      .where(
        and(eq(trResolvedEvents.portfolioId, portfolio.id), eq(trResolvedEvents.source, "pytr")),
      );
    expect(pytrRows.length).toBe(0);
  });
});
