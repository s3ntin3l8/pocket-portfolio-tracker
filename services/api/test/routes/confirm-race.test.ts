import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { instruments, screenshotImports, transactions } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";
import { lockDraftImport } from "../../src/routes/imports/helpers.js";
import type { ParsedTransaction } from "@portfolio/schema";
import type { ScreenshotParser } from "../../src/services/parsers/types.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
  return new SignJWT({ email: `${sub}@test.example` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

// Cross-source race fixture: a CSV import and a screenshot import that carry
// the SAME economic BBCA trade. Pre-fix, the dedup check ran outside the
// write tx — both confirms would see "no committed row" and both would write
// the BBCA trade, manufacturing a duplicate position. Post-fix, the in-tx
// SELECT ... FOR UPDATE serialises them: the second confirm waits for the
// first's commit and returns 409 unless the caller already acknowledged.
const BBCA_TRADE = {
  assetClass: "equity" as const,
  action: "buy" as const,
  ticker: "BBCA",
  name: "Bank Central Asia",
  quantity: "100",
  unit: "shares" as const,
  price: "9500",
  fees: "0",
  currency: "IDR",
  executedAt: new Date("2026-01-15T00:00:00.000Z"),
  confidence: 0.9,
} satisfies ParsedTransaction;

const CSV_A = [
  "date,action,assetClass,name,ticker,quantity,unit,price,fees,currency",
  "2026-01-15,buy,equity,Bank Central Asia,BBCA,100,shares,9500,0,IDR",
].join("\n");

// Second screenshot import carrying the same BBCA trade — the source tag
// differs ("screenshot" vs "csv") and the content hash differs, so the
// unique index `(portfolioId, source, externalId)` does NOT catch it; only
// the cross-source dedup check does.
const SCREENSHOT_PARSER: ScreenshotParser = {
  name: "mock",
  isConfigured: () => true,
  parse: async () => ({ drafts: [BBCA_TRADE], contracts: [] }),
};

// Build a raw multipart/form-data payload that the screenshot upload route accepts.
function screenshotPart(buf: Buffer, contentType: string, filename = "upload.png") {
  const boundary = "----RaceBoundary";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    buf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    payload,
  };
}

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey, screenshotParser: SCREENSHOT_PARSER });
});

afterAll(async () => {
  await app.close();
  await closeDb();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
});

describe("POST /imports/confirm — concurrent cross-source dedup (#B11)", () => {
  it("two concurrent confirms of cross-source duplicates → exactly one 201 + one 409 (no double-write)", async () => {
    const t = await token("race-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Race", baseCurrency: "IDR" },
      })
    ).json().id;

    // Stage a CSV import carrying the BBCA trade.
    const rA = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: CSV_A },
    });
    expect(rA.statusCode).toBe(201);
    const importA = rA.json().importId as string;
    const draftsA = rA.json().drafts as ParsedTransaction[];

    // Stage a screenshot import carrying the same BBCA trade. Different
    // parser/source → different externalId → unique index does not catch it.
    const form = screenshotPart(Buffer.from("fake-png"), "image/png", "race.png");
    const rB = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(rB.statusCode).toBe(201);
    const importB = rB.json().importId as string;
    const draftsB = rB.json().drafts as ParsedTransaction[];

    // Fire both confirms at the same time. Pre-fix, both would clear the 409
    // dedup check (it ran outside the write tx) and both would write the
    // BBCA trade → two duplicate positions. Post-fix, the in-tx
    // SELECT ... FOR UPDATE on the portfolio row serialises them: the second
    // confirm waits, then sees the first's commit and returns 409.
    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/imports/${importA}/confirm`,
        headers: auth(t),
        payload: { portfolioId, transactions: draftsA },
      }),
      app.inject({
        method: "POST",
        url: `/imports/${importB}/confirm`,
        headers: auth(t),
        payload: { portfolioId, transactions: draftsB },
      }),
    ]);

    const codes = [resA.statusCode, resB.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const winner = resA.statusCode === 201 ? resA : resB;
    const loser = resA.statusCode === 409 ? resA : resB;
    expect(loser.json().error).toBe("duplicate_transactions");
    expect(loser.json().count).toBe(1);
    expect(winner.json().confirmed).toBe(1);

    // Hard invariant: exactly one BBCA position with quantity 100 — never two.
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    const hs = holdings.json().holdings as Array<{ quantity: string }>;
    expect(hs).toHaveLength(1);
    expect(Number(hs[0].quantity)).toBe(100);
  });

  it("acknowledging duplicates lets the second confirm write through; the unique index absorbs the duplicate", async () => {
    const t = await token("race-ack-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "RaceAck", baseCurrency: "IDR" },
      })
    ).json().id;

    const rA = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: CSV_A },
    });
    const form = screenshotPart(Buffer.from("fake-png"), "image/png", "ack.png");
    const rB = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });

    // Both opt into acknowledging duplicates. The lock still serialises them;
    // the second confirm sees the first's commit and acknowledges it. The
    // BBCA externalIds differ (csv vs screenshot), so the unique index
    // allows both writes — but the cross-source dedup is now a deliberate,
    // acknowledged decision rather than an invisible double-write.
    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/imports/${rA.json().importId}/confirm`,
        headers: auth(t),
        payload: {
          portfolioId,
          transactions: rA.json().drafts,
          acknowledgeDuplicates: true,
        },
      }),
      app.inject({
        method: "POST",
        url: `/imports/${rB.json().importId}/confirm`,
        headers: auth(t),
        payload: {
          portfolioId,
          transactions: rB.json().drafts,
          acknowledgeDuplicates: true,
        },
      }),
    ]);

    expect(resA.statusCode).toBe(201);
    expect(resB.statusCode).toBe(201);
  });
});

describe("POST /imports/:importId/confirm — concurrent same-import status guard", () => {
  it("two concurrent confirms for the same import → exactly one 201 + one 409, one transaction written", async () => {
    const t = await token("same-import-confirm-race");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "SameImportConfirm", baseCurrency: "IDR" },
      })
    ).json().id as string;

    const staged = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: CSV_A },
    });
    expect(staged.statusCode).toBe(201);
    const importId = staged.json().importId as string;
    const drafts = staged.json().drafts as ParsedTransaction[];

    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/imports/${importId}/confirm`,
        headers: auth(t),
        payload: { portfolioId, transactions: drafts },
      }),
      app.inject({
        method: "POST",
        url: `/imports/${importId}/confirm`,
        headers: auth(t),
        payload: { portfolioId, transactions: drafts },
      }),
    ]);

    const sorted = [resA, resB].sort((a, b) => a.statusCode - b.statusCode);
    expect(sorted[0].statusCode).toBe(201);
    expect(sorted[1].statusCode).toBe(409);
    expect(sorted[1].json().error).toBe("already_confirmed");

    const rows = await getDb()
      .select()
      .from(transactions)
      .where(eq(transactions.importId, importId));
    expect(rows).toHaveLength(1);
  });

  it("concurrent confirm and resolve-manual for the same import → exactly one succeeds + one 409, one transaction for the draft", async () => {
    const t = await token("confirm-vs-resolve-manual-race");
    const mkPortfolio = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "EUR" },
        })
      ).json().id as string;
    const depot = await mkPortfolio("ConfirmDepot");
    const handDepot = await mkPortfolio("HandDepot");

    const [inst] = await getDb()
      .insert(instruments)
      .values({
        symbol: "RACEM",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Race Manual AG",
        isin: "DE000RACEM001",
      })
      .returning();

    const proposeDraft = {
      action: "buy" as const,
      isin: "DE000RACEM001",
      quantity: "3",
      price: "101.25",
      currency: "EUR",
      executedAt: "2026-03-04",
    };

    const proposed = await app.inject({
      method: "POST",
      url: "/imports/propose",
      headers: auth(t),
      payload: { transactions: [proposeDraft] },
    });
    expect(proposed.statusCode).toBe(201);
    const importId = proposed.json().importId as string;
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, importId));
    const confirmDrafts = (imp!.parsedJson as { drafts: ParsedTransaction[] }).drafts;

    const byHand = await app.inject({
      method: "POST",
      url: `/portfolios/${handDepot}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: inst!.id,
        quantity: "3",
        price: "101.30",
        currency: "EUR",
        executedAt: "2026-03-04T00:00:00.000Z",
      },
    });
    expect(byHand.statusCode).toBe(201);
    const transactionId = byHand.json().id as string;

    const [resConfirm, resResolve] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/imports/${importId}/confirm`,
        headers: auth(t),
        payload: { portfolioId: depot, transactions: confirmDrafts },
      }),
      app.inject({
        method: "POST",
        url: `/imports/${importId}/resolve-manual`,
        headers: auth(t),
        payload: { transactionId },
      }),
    ]);

    const okStatuses = [200, 201];
    const confirmWon = okStatuses.includes(resConfirm.statusCode);
    const resolveWon = okStatuses.includes(resResolve.statusCode);
    expect(confirmWon !== resolveWon).toBe(true);

    const loser = confirmWon ? resResolve : resConfirm;
    expect(loser.statusCode).toBe(409);
    expect(loser.json().error).toBe("already_confirmed");

    const linkedRows = await getDb()
      .select()
      .from(transactions)
      .where(eq(transactions.importId, importId));
    expect(linkedRows).toHaveLength(1);
  });
});

describe("lockDraftImport — deterministic in-transaction status guard", () => {
  it("returns ok while draft, already_confirmed after flip to confirmed, not_draft after discard, and not_found when missing", async () => {
    const t = await token("lock-draft-import-user");
    const staged = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: CSV_A },
    });
    expect(staged.statusCode).toBe(201);
    const importId = staged.json().importId as string;

    const db = getDb();
    const [imp] = await db
      .select({ userId: screenshotImports.userId })
      .from(screenshotImports)
      .where(eq(screenshotImports.id, importId));
    const userId = imp!.userId;

    // 1. Still a draft → returns ok with parsedJson.
    const draftResult = await db.transaction((tx) => lockDraftImport(tx, importId, userId));
    expect(draftResult.kind).toBe("ok");
    if (draftResult.kind === "ok") {
      expect(draftResult.parsedJson).toBeTruthy();
    }

    // 2. Flipped to confirmed → returns not_draft / already_confirmed.
    await db
      .update(screenshotImports)
      .set({ status: "confirmed" })
      .where(eq(screenshotImports.id, importId));
    const confirmedResult = await db.transaction((tx) => lockDraftImport(tx, importId, userId));
    expect(confirmedResult).toEqual({ kind: "not_draft", error: "already_confirmed" });

    // 3. Flipped to discarded → returns not_draft / not_draft.
    await db
      .update(screenshotImports)
      .set({ status: "discarded" })
      .where(eq(screenshotImports.id, importId));
    const discardedResult = await db.transaction((tx) => lockDraftImport(tx, importId, userId));
    expect(discardedResult).toEqual({ kind: "not_draft", error: "not_draft" });

    // 4. Missing import (or wrong user) → returns not_found.
    const missingResult = await db.transaction((tx) =>
      lockDraftImport(tx, "00000000-0000-0000-0000-000000000000", userId),
    );
    expect(missingResult).toEqual({ kind: "not_found" });
  });
});
