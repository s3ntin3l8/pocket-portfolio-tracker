import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { screenshotImports, transactions } from "@portfolio/db";
import { shortHash } from "../../src/services/parsers/hash.js";
import { lockDraftImportRow } from "../../src/routes/imports/helpers.js";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { ISSUER, AUDIENCE, auth, CSV, DKB_GIRO_CSV, type App } from "./imports-fixture.js";

let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
  return new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

describe("CSV import → confirm flow", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    // This block shares one app across many tests, so the global rate limiter (default
    // 100/min) accumulates and would 429 later tests. Lift it for the suite.
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("imports drafts, confirms to transactions, and 409s on re-confirm", async () => {
    const t = await token("imp-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "BCA", baseCurrency: "IDR" },
      })
    ).json().id;

    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();
    expect(drafts).toHaveLength(1);

    const got = await app.inject({
      method: "GET",
      url: `/imports/${importId}`,
      headers: auth(t),
    });
    expect(got.statusCode).toBe(200);
    expect(got.json().status).toBe("draft");

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);
    expect(confirm.json().confirmed).toBe(1);

    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(1);

    const again = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(again.statusCode).toBe(409);
  });

  const upload = (t: string, content: string) =>
    app.inject({ method: "POST", url: "/imports/csv", headers: auth(t), payload: { content } });

  const storedHash = async (importId: string) => {
    const [row] = await app.db
      .select({ contentHash: screenshotImports.contentHash })
      .from(screenshotImports)
      .where(eq(screenshotImports.id, importId));
    return row!.contentHash;
  };

  it("stores a SHA-256 content hash and recognises the same content again", async () => {
    const t = await token("imp-sha");
    const first = await upload(t, CSV);
    expect(first.statusCode).toBe(201);
    expect(await storedHash(first.json().importId)).toMatch(/^[0-9a-f]{64}$/);

    const again = await upload(t, CSV);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ importId: first.json().importId, alreadyExists: true });
  });

  it("recognises an import stored under the legacy 32-bit hash, for its owner only", async () => {
    const t = await token("imp-legacy-hash");
    const first = await upload(t, CSV);
    const { importId } = first.json();
    await app.db
      .update(screenshotImports)
      .set({ contentHash: shortHash(CSV) })
      .where(eq(screenshotImports.id, importId));

    const again = await upload(t, CSV);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ importId, alreadyExists: true });
    expect(await storedHash(importId)).toBe(shortHash(CSV));

    const other = await upload(await token("imp-legacy-other"), CSV);
    expect(other.statusCode).toBe(201);
  });

  it("creates two imports for contents that collide under the 32-bit hash", async () => {
    const t = await token("imp-collision");
    const a = CSV.replace("Bank Central Asia", "Fund 10");
    const b = CSV.replace("Bank Central Asia", "Fund 0Q");
    expect(shortHash(a)).toBe(shortHash(b));

    const first = await upload(t, a);
    const second = await upload(t, b);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json().importId).not.toBe(first.json().importId);
  });

  it("writes every DKB cash row once, including repeats of a long number and identical rows", async () => {
    const t = await token("dkb-cash-ids");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "DKB cash", baseCurrency: "EUR", cashCounted: true },
      })
    ).json().id;

    const row = (date: string, vz: string) =>
      `"${date}";"${date}";"Gebucht";"Max Mustermann";"Testbank AG";"${vz}";"Ausgang";"0000000000";"-50";"";"";""`;
    const file = (period: string) =>
      [
        '"Girokonto";"DE78120300001066505387"', // pragma: allowlist secret
        `"Zeitraum:";"${period}"`,
        '""',
        '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
        row("01.04.26", "Sparrate Vertrag 123456789012345"),
        row("01.05.26", "Sparrate Vertrag 123456789012345"),
        row("01.06.26", "Sparrate Vertrag 123456789012345"),
        row("02.06.26", "Taschengeld"),
        row("02.06.26", "Taschengeld"),
      ].join("\n");

    const importAndConfirm = async (content: string) => {
      const imp = await app.inject({
        method: "POST",
        url: "/imports/csv",
        headers: auth(t),
        payload: { content, format: "dkb" },
      });
      expect(imp.statusCode).toBe(201);
      const { importId, drafts } = imp.json();
      const res = await app.inject({
        method: "POST",
        url: `/imports/${importId}/confirm`,
        headers: auth(t),
        payload: { portfolioId, transactions: drafts, acknowledgeDuplicates: true },
      });
      expect(res.statusCode).toBe(201);
    };
    const count = async () =>
      (
        await app.inject({
          method: "GET",
          url: `/portfolios/${portfolioId}/transactions?all=1`,
          headers: auth(t),
        })
      ).json().length;

    await importAndConfirm(file("01.04.2026 - 15.06.2026"));
    expect(await count()).toBe(5);
    // A later export with the same rows: a different file hash, so only the row ids dedup.
    await importAndConfirm(file("01.04.2026 - 30.06.2026"));
    expect(await count()).toBe(5);
  });

  it("stages a deterministic import then materializes it into the account-matched portfolio", async () => {
    const t = await token("mat-user");
    // Portfolio carries the DKB Girokonto IBAN, so the upload suggests it.
    const pid = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: {
          name: "DKB matched",
          baseCurrency: "EUR",
          accountNumber: "DE78120300001066505387",
          cashCounted: true,
        },
      })
    ).json().id;

    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV, format: "dkb" },
    });
    expect(imp.statusCode).toBe(201);
    const body = imp.json();
    // Always staged now: the account match is surfaced as a suggestion (conscious confirm),
    // never auto-written. The drafts come back for the confirm-portfolio step.
    expect(body.materialized).toBeFalsy();
    expect(body.suggestedPortfolioId).toBe(pid);
    expect(body.drafts.length).toBe(4);

    // Confirm-portfolio step: materialize the staged drafts into the chosen portfolio.
    const mat = await app.inject({
      method: "POST",
      url: `/imports/${body.importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(mat.statusCode).toBe(201);
    expect(mat.json().materialized).toBe(true);
    expect(mat.json().materializedCount).toBe(4);

    // The rows live in the transactions table as status='draft'.
    const list = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions?all=1`,
      headers: auth(t),
    });
    const rows = list.json() as Array<{ status: string; source: string }>;
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.status === "draft")).toBe(true);
    expect(rows.every((r) => r.source === "csv")).toBe(true);

    // Excluded from derivations until confirmed — the savings-plan buy is not yet a holding.
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(0);

    // Confirming them (bulk) flips to normal and they start counting.
    const ids = rows.length ? (list.json() as Array<{ id: string }>).map((r) => r.id) : [];
    const resolve = await app.inject({
      method: "POST",
      url: `/portfolios/${pid}/transactions/resolve-drafts`,
      headers: auth(t),
      payload: { ids, action: "confirm" },
    });
    expect(resolve.json().updated).toBe(4);
    const holdings2 = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/holdings`,
      headers: auth(t),
    });
    expect(holdings2.json().holdings.length).toBeGreaterThan(0);
  });

  it("materialize guards: unknown import, bad portfolio, empty drafts, already-confirmed", async () => {
    const t = await token("mat-guards");
    const pid = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Guards", baseCurrency: "EUR" },
      })
    ).json().id;

    // Unknown import → 404.
    const unknown = await app.inject({
      method: "POST",
      url: `/imports/00000000-0000-0000-0000-000000000000/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(unknown.statusCode).toBe(404);

    // Stage a DKB CSV (yields drafts; the guard portfolio has no account number → no match).
    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV, format: "dkb" },
    });
    const importId = imp.json().importId as string;

    // Bad target portfolio → 404.
    const badPf = await app.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: "00000000-0000-0000-0000-000000000000" },
    });
    expect(badPf.statusCode).toBe(404);

    // Materialize into a valid portfolio → 201, then a second call → 409 already_confirmed.
    const ok = await app.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(ok.statusCode).toBe(201);
    const again = await app.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe("already_confirmed");

    // A staged import with no drafts → 400 nothing_to_materialize.
    const empty = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: "date,action,quantity,price\n", format: "generic" },
    });
    const emptyMat = await app.inject({
      method: "POST",
      url: `/imports/${empty.json().importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(emptyMat.statusCode).toBe(400);
    expect(emptyMat.json().error).toBe("nothing_to_materialize");
  });

  const depot = async (t: string, name: string) =>
    (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name, baseCurrency: "EUR" },
      })
    ).json().id as string;

  const materialize = (t: string, importId: string, portfolioId: string) =>
    app.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId },
    });

  const rowsOfImport = (importId: string) =>
    app.db
      .select({ portfolioId: transactions.portfolioId })
      .from(transactions)
      .where(eq(transactions.importId, importId));

  it("materialize: two overlapping calls for different depots write one depot only", async () => {
    const t = await token("mat-race");
    const a = await depot(t, "Race A");
    const b = await depot(t, "Race B");
    const importId = (await upload(t, CSV)).json().importId as string;

    // Hold both requests at the write transaction, so both have passed the unlocked status check
    // before either writes. Left to themselves they may simply run one after the other.
    const open = app.db.transaction.bind(app.db);
    let release!: () => void;
    const bothArrived = new Promise<void>((resolve) => (release = resolve));
    let arrived = 0;
    const gate = vi.spyOn(app.db, "transaction").mockImplementation(async (run, config) => {
      if (++arrived === 2) release();
      await bothArrived;
      return open(run, config);
    });

    const results = await Promise.all([materialize(t, importId, a), materialize(t, importId, b)]);
    gate.mockRestore();
    expect(arrived).toBe(2);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error).toBe("already_confirmed");

    const winner = results.find((r) => r.statusCode === 201)!.json().portfolioId;
    const rows = await rowsOfImport(importId);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.portfolioId))).toEqual(new Set([winner]));
  });

  // PGlite runs one transaction at a time, so the race test above cannot see the row lock
  // itself; assert the FOR UPDATE on the query instead, like the last-admin lock test.
  it("materialize: locks the import row FOR UPDATE so overlapping calls serialise on Postgres", () => {
    const { sql } = lockDraftImportRow(
      app.db,
      "00000000-0000-0000-0000-000000000000",
      "00000000-0000-0000-0000-000000000000",
    ).toSQL();
    expect(sql).toMatch(/for update$/);
  });

  it("materialize: a discarded import answers 409 not_draft and writes nothing", async () => {
    const t = await token("mat-discarded");
    const pid = await depot(t, "Discarded");
    const importId = (await upload(t, CSV)).json().importId as string;
    await app.db
      .update(screenshotImports)
      .set({ status: "discarded" })
      .where(eq(screenshotImports.id, importId));

    const res = await materialize(t, importId, pid);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("not_draft");
    expect(await rowsOfImport(importId)).toEqual([]);
  });

  it("materialize: a discarded empty import answers 409 not_draft, not 400", async () => {
    const t = await token("mat-discarded-empty");
    const pid = await depot(t, "DiscardedEmpty");
    const importId = (await upload(t, "date,action,quantity,price\n")).json().importId as string;
    await app.db
      .update(screenshotImports)
      .set({ status: "discarded" })
      .where(eq(screenshotImports.id, importId));

    const res = await materialize(t, importId, pid);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("not_draft");
  });

  it("account-check pre-flight: flags the selected-portfolio mismatch, clears on the matched one (#197)", async () => {
    const t = await token("acct-check");
    // Portfolio A carries the file's IBAN — it's the file's true owner.
    const a = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "DKB", baseCurrency: "EUR", accountNumber: "DE78120300001066505387" },
      })
    ).json().id;
    // Portfolio B has its own, differing account number.
    const b = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Other", baseCurrency: "EUR", accountNumber: "DE00111122223333444455" },
      })
    ).json().id;

    const importId = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: DKB_GIRO_CSV, format: "dkb" },
      })
    ).json().importId as string;

    // Selecting B (the wrong portfolio) → the file looks like it belongs to A.
    const wrong = await app.inject({
      method: "POST",
      url: `/imports/account-check`,
      headers: auth(t),
      payload: { units: [{ importId, portfolioId: b }] },
    });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json().mismatches).toEqual([
      expect.objectContaining({
        importId,
        kind: "other_portfolio",
        matchedPortfolioId: a,
        matchedName: "DKB",
        detected: "DE78120300001066505387",
      }),
    ]);

    // Selecting A (the matched portfolio) → nothing to warn about.
    const right = await app.inject({
      method: "POST",
      url: `/imports/account-check`,
      headers: auth(t),
      payload: { units: [{ importId, portfolioId: a }] },
    });
    expect(right.statusCode).toBe(200);
    expect(right.json().mismatches).toEqual([]);

    // pytr imports are exempt (sync is always bound to its connection's portfolio): flip the
    // parser and the same mismatching unit now yields no warning.
    await app.db
      .update(screenshotImports)
      .set({ parser: "pytr" })
      .where(eq(screenshotImports.id, importId));
    const pytr = await app.inject({
      method: "POST",
      url: `/imports/account-check`,
      headers: auth(t),
      payload: { units: [{ importId, portfolioId: b }] },
    });
    expect(pytr.statusCode).toBe(200);
    expect(pytr.json().mismatches).toEqual([]);
  });

  it("a cash-outside portfolio imports the cash movements but does not count them (#326)", async () => {
    const t = await token("dkb-cash-outside");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        // Cash-outside (the default): the cash is recorded but outside the boundary.
        payload: { name: "DKB cash-outside", baseCurrency: "EUR" },
      })
    ).json().id;

    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV, format: "dkb" },
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);
    // All four rows are written — the deposit and the withdrawal included.
    expect(confirm.json().confirmed).toBe(4);

    // The cash rows are hidden from the transaction list (the boundary decides what is
    // shown), but they are stored: flipping the toggle reveals them.
    const hidden = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?all=1`,
      headers: auth(t),
    });
    expect(hidden.json()).toHaveLength(2);

    // And they do not count towards the contribution: the invested capital only
    // (0.3355 × 74.506). The €75 deposit and the €509.59 withdrawal are cash outside the
    // boundary, and the €0.67 dividend is income — neither is contributed capital.
    const contrib = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/contributions`,
      headers: auth(t),
    });
    expect(contrib.json().totalContributed).toBe("24.996763");
  });

  it("imports a DKB Girokonto export: securities + cash, idempotent on re-import", async () => {
    const t = await token("dkb-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "DKB", baseCurrency: "EUR", cashCounted: true },
      })
    ).json().id;

    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV, format: "dkb" },
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();
    expect(drafts).toHaveLength(4); // dividend, savings-plan buy, deposit, withdrawal

    const stored = await app.inject({
      method: "GET",
      url: `/imports/${importId}`,
      headers: auth(t),
    });
    expect(stored.json().parser).toBe("dkb");

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);
    const txns = confirm.json().transactions as Array<{
      type: string;
      source: string;
      currency: string;
      instrumentId: string | null;
    }>;
    expect(txns).toHaveLength(4);
    expect(txns.every((x) => x.source === "csv")).toBe(true);
    expect(txns.every((x) => x.currency === "EUR")).toBe(true);
    // Cash rows have no instrument; securities rows do.
    const cash = txns.filter((x) => x.type === "deposit" || x.type === "withdrawal");
    const securities = txns.filter((x) => x.type === "savings_plan" || x.type === "dividend");
    expect(cash).toHaveLength(2);
    expect(cash.every((x) => x.instrumentId === null)).toBe(true);
    expect(securities.every((x) => x.instrumentId !== null)).toBe(true);

    // Re-uploading the same export: the file fingerprint returns the confirmed import
    // (no new draft created). The idempotency guarantee is now enforced at the upload
    // level before a new draft would be spawned.
    const reImp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV, format: "dkb" },
    });
    expect(reImp.json().alreadyConfirmed).toBe(true);
    expect(reImp.json().importId).toBe(importId);
  });

  it("auto-detects the parser when format is omitted (DKB vs generic)", async () => {
    const t = await token("auto-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Auto", baseCurrency: "EUR" },
      })
    ).json().id;

    // No format → the DKB Girokonto export is recognised and parsed as DKB.
    const dkb = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV },
    });
    expect(dkb.statusCode).toBe(201);
    expect(dkb.json().drafts).toHaveLength(4);
    const dkbDetail = (
      await app.inject({ method: "GET", url: `/imports/${dkb.json().importId}`, headers: auth(t) })
    ).json();
    expect(dkbDetail.parser).toBe("dkb");
    // The single-import endpoint returns the parsed drafts (powers the review screen).
    expect(dkbDetail.drafts).toHaveLength(4);
    expect(dkbDetail.status).toBe("draft");

    // No format → the generic column CSV falls through to the generic parser.
    const generic = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(generic.statusCode).toBe(201);
    expect(generic.json().drafts).toHaveLength(1);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/imports/${generic.json().importId}`,
          headers: auth(t),
        })
      ).json().parser,
    ).toBe("csv");
  });

  it("lists imports, discards a draft, and undoes a confirmed import", async () => {
    const t = await token("hist-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Hist", baseCurrency: "IDR" },
      })
    ).json().id;

    // One draft we'll discard, one we'll confirm then undo.
    // Use distinct CSV content so the file fingerprint creates two separate imports.
    const CSV_BMRI = `date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n2026-01-16,buy,equity,BMRI,Bank Mandiri,200,shares,6000,0,IDR`;
    const draftImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    const confirmImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV_BMRI },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${confirmImp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: confirmImp.drafts },
    });

    // List: newest first, with status + count.
    const list = await app.inject({ method: "GET", url: "/imports", headers: auth(t) });
    expect(list.statusCode).toBe(200);
    const rows = list.json() as Array<{ id: string; status: string; count: number }>;
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.id)).toContain(draftImp.importId);
    expect(rows.find((r) => r.id === confirmImp.importId)!.status).toBe("confirmed");
    expect(rows.find((r) => r.id === draftImp.importId)!.count).toBe(1);

    // Discard the draft (confirmed imports can't be discarded — 409).
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/imports/${draftImp.importId}/discard`,
          headers: auth(t),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/imports/${confirmImp.importId}/discard`,
          headers: auth(t),
        })
      ).statusCode,
    ).toBe(409);

    // Undo the confirmed import: its transaction is removed and it's marked discarded.
    const undo = await app.inject({
      method: "DELETE",
      url: `/imports/${confirmImp.importId}`,
      headers: auth(t),
    });
    expect(undo.statusCode).toBe(200);
    expect(undo.json().removed).toBe(1);
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(0);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/imports/${confirmImp.importId}`,
          headers: auth(t),
        })
      ).json().status,
    ).toBe("discarded");

    // Another user can't touch these imports.
    const other = await token("hist-other");
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/imports/${draftImp.importId}`,
          headers: auth(other),
        })
      ).statusCode,
    ).toBe(404);
  });

  it("clears a discarded import (hard-delete)", async () => {
    const t = await token("clear-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "ClearTest", baseCurrency: "IDR" },
      })
    ).json().id;

    // Create a draft and discard it.
    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/discard`,
      headers: auth(t),
    });

    // Clear should hard-delete the row → 204, then 404 on GET, and absent from list.
    const clear = await app.inject({
      method: "DELETE",
      url: `/imports/${imp.importId}/clear`,
      headers: auth(t),
    });
    expect(clear.statusCode).toBe(204);

    expect(
      (await app.inject({ method: "GET", url: `/imports/${imp.importId}`, headers: auth(t) }))
        .statusCode,
    ).toBe(404);

    const list = await app.inject({ method: "GET", url: "/imports", headers: auth(t) });
    expect(list.json().map((r: { id: string }) => r.id)).not.toContain(imp.importId);
  });

  it("rejects clear on a draft or confirmed import (409)", async () => {
    const t = await token("clear-409-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "ClearTest2", baseCurrency: "IDR" },
      })
    ).json().id;

    // draft → 409
    const draftImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/imports/${draftImp.importId}/clear`,
          headers: auth(t),
        })
      ).statusCode,
    ).toBe(409);

    // confirmed → 409
    await app.inject({
      method: "POST",
      url: `/imports/${draftImp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: draftImp.drafts },
    });
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/imports/${draftImp.importId}/clear`,
          headers: auth(t),
        })
      ).statusCode,
    ).toBe(409);
  });

  it("rejects clear from another user (404)", async () => {
    const owner = await token("clear-owner");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(owner),
        payload: { name: "ClearOwner", baseCurrency: "IDR" },
      })
    ).json().id;

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(owner),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/discard`,
      headers: auth(owner),
    });

    const other = await token("clear-other");
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/imports/${imp.importId}/clear`,
          headers: auth(other),
        })
      ).statusCode,
    ).toBe(404);
  });

  it("bulk-clears only the caller's discarded imports", async () => {
    const t = await token("bulk-clear-user");
    await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "BulkClear", baseCurrency: "IDR" },
    });

    // Three imports: discard two, leave one as a draft.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const imp = (
        await app.inject({
          method: "POST",
          url: `/imports/csv`,
          headers: auth(t),
          // Vary the content so each is a distinct import (file-level dedup otherwise
          // collapses identical re-uploads onto the same draft row).
          payload: { content: `${CSV}\n# import ${i}` },
        })
      ).json();
      ids.push(imp.importId);
    }
    const [discardedA, discardedB, draftId] = ids;
    for (const id of [discardedA, discardedB]) {
      await app.inject({ method: "POST", url: `/imports/${id}/discard`, headers: auth(t) });
    }

    // Another user's discarded import — must not be touched by t's bulk-clear.
    const other = await token("bulk-clear-other");
    await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(other),
      payload: { name: "OtherBulk", baseCurrency: "IDR" },
    });
    const otherImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(other),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${otherImp.importId}/discard`,
      headers: auth(other),
    });

    // Clear all four ids in one request: only t's two discarded rows are removed —
    // the draft (not discarded) and the other user's row (not owned) are skipped.
    const res = await app.inject({
      method: "POST",
      url: "/imports/bulk-clear",
      headers: auth(t),
      payload: { ids: [discardedA, discardedB, draftId, otherImp.importId] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().cleared).toBe(2);

    // The discarded rows are gone; the draft survives.
    const remaining = (await app.inject({ method: "GET", url: "/imports", headers: auth(t) }))
      .json()
      .map((r: { id: string }) => r.id);
    expect(remaining).not.toContain(discardedA);
    expect(remaining).not.toContain(discardedB);
    expect(remaining).toContain(draftId);

    // The other user's discarded row is untouched.
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/imports/${otherImp.importId}`,
          headers: auth(other),
        })
      ).statusCode,
    ).toBe(200);
  });

  it("rejects bulk-clear with an empty id list (400)", async () => {
    const t = await token("bulk-clear-empty-user");
    const res = await app.inject({
      method: "POST",
      url: "/imports/bulk-clear",
      headers: auth(t),
      payload: { ids: [] },
    });
    expect(res.statusCode).toBe(400);
  });

  it("bulk-deletes a mixed selection: discards drafts, undoes confirmed, clears discarded", async () => {
    const t = await token("bulk-delete-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "BulkDelete", baseCurrency: "IDR" },
      })
    ).json().id;

    // Three distinct imports.
    const mk = async (i: number) =>
      (
        await app.inject({
          method: "POST",
          url: `/imports/csv`,
          headers: auth(t),
          payload: { content: `${CSV}\n# bd ${i}` },
        })
      ).json();
    const draft = await mk(1); // stays a draft → discard
    const confirmed = await mk(2); // confirm → undo (removes its transaction)
    const discarded = await mk(3); // discard first → clear

    await app.inject({
      method: "POST",
      url: `/imports/${confirmed.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: confirmed.drafts },
    });
    await app.inject({
      method: "POST",
      url: `/imports/${discarded.importId}/discard`,
      headers: auth(t),
    });

    // Another user's draft — must be skipped (IDOR).
    const other = await token("bulk-delete-other");
    await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(other),
      payload: { name: "OtherBD", baseCurrency: "IDR" },
    });
    const otherImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(other),
        payload: { content: CSV },
      })
    ).json();

    const res = await app.inject({
      method: "POST",
      url: "/imports/bulk-delete",
      headers: auth(t),
      payload: {
        ids: [draft.importId, confirmed.importId, discarded.importId, otherImp.importId],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      discarded: 1,
      undone: 1,
      cleared: 1,
      removedTransactions: 1,
    });

    // Confirmed import's transaction was removed.
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(0);

    // Draft + confirmed are now discarded (kept for the audit trail); the already-discarded
    // row was hard-cleared (404).
    expect(
      (
        await app.inject({ method: "GET", url: `/imports/${draft.importId}`, headers: auth(t) })
      ).json().status,
    ).toBe("discarded");
    expect(
      (
        await app.inject({ method: "GET", url: `/imports/${confirmed.importId}`, headers: auth(t) })
      ).json().status,
    ).toBe("discarded");
    expect(
      (await app.inject({ method: "GET", url: `/imports/${discarded.importId}`, headers: auth(t) }))
        .statusCode,
    ).toBe(404);

    // The other user's draft is untouched.
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/imports/${otherImp.importId}`,
          headers: auth(other),
        })
      ).json().status,
    ).toBe("draft");
  });
});
