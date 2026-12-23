import { describe, it, expect, expectTypeOf, beforeAll, afterAll, vi } from "vitest";
import { integrityResults } from "@portfolio/db";
import { closeDb } from "../../src/db/client.js";
import type { IntegrityAbstention, IntegrityFinding } from "@portfolio/api-client";
import {
  collectBodies,
  RULES,
  type Abstention,
  type Finding,
} from "../../src/services/integrity/index.js";
import type * as Integrity from "../../src/services/integrity/index.js";
import { buildIntegrityApp, loadLedger, type App, type LoadedLedger } from "../integrity/ledger.js";
import { eurBasic } from "../integrity/ledgers/eur-basic.js";
import { degraded } from "../integrity/ledgers/degraded.js";
import { multiBase } from "../integrity/ledgers/multi-base.js";

// GET /me/integrity: the invariants run in-process with the caller's own credential.

// The real collector, wrapped so a test can assert that reading the stored result never runs it.
vi.mock("../../src/services/integrity/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof Integrity>();
  return { ...actual, collectBodies: vi.fn(actual.collectBodies) };
});

let app: App;
let sign: (sub: string) => Promise<string>;
let l: LoadedLedger;
const logLines: string[] = [];

beforeAll(async () => {
  ({ app, sign } = await buildIntegrityApp({
    logStream: { write: (line: string) => void logLines.push(line) },
  }));
  // A foreign-base portfolio plus a degraded one cover both the FX and the exclusion paths.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(multiBase.asOf) });
  l = await loadLedger(app, sign, multiBase);
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await app.close();
  await closeDb();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
});

describe("GET /me/integrity", () => {
  it("reports no findings on consistent data, and which rules it ran", async () => {
    const res = await app.inject({ method: "GET", url: "/me/integrity", headers: l.headers });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.findings).toEqual([]);
    expect(body.portfolioCount).toBe(2);
    // Pinned against the implementations that run, not the id list the report is built from.
    expect(body.rulesRun).toHaveLength(Object.keys(RULES).length);
    expect(body.rulesRun).toEqual(Object.keys(RULES));
    expect(Number.isNaN(Date.parse(body.checkedAt))).toBe(false);
    // The SEK-base depot is not in the display currency, so summing the histories needs FX the
    // check does not do: that rule reports it skipped the data instead of counting as passed.
    // ... and since the per-portfolio series are not collected either, the ordering check says
    // so for each portfolio rather than silently covering only the aggregate series.
    // The ledger stores no snapshots, so /insights has no curve, no months and no benchmark box:
    // its three rules say they compared nothing rather than passing.
    // No depot has an FSA allocation, so the year ledger has no tax estimate for either tax
    // year the check fetches: YEARS_TAX says it compared nothing there.
    const ids = Object.values(l.portfolioIds);
    const year = new Date().getUTCFullYear();
    expect(body.abstentions).toHaveLength(ids.length + 6);
    expect(body.abstentions).toEqual(
      expect.arrayContaining([
        { rule: "HISTORY_SUMS_PORTFOLIOS", scope: "networth", reason: "foreign_currency" },
        { rule: "DRAWDOWN_UNDERWATER", scope: "networth", reason: "not_available" },
        { rule: "BENCHMARK_LEGS", scope: "networth", reason: "not_available" },
        { rule: "STREAK_MONTHS", scope: "networth", reason: "not_available" },
        { rule: "YEARS_TAX", scope: `networth:${year}`, reason: "not_available" },
        { rule: "YEARS_TAX", scope: `networth:${year - 1}`, reason: "not_available" },
        ...ids.map((id) => ({
          rule: "HISTORY_ORDERED",
          scope: `portfolio:${id}`,
          // The same cause as the sum rule's skip, explained the same way.
          reason: "foreign_currency",
        })),
      ]),
    );
  });

  it("works with a read-scoped personal access token", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: l.headers,
      payload: { name: "integrity", scope: "read" },
    });
    expect(created.statusCode).toBe(201);
    const pat = created.json().token as string;
    const res = await app.inject({
      method: "GET",
      url: "/me/integrity",
      headers: { authorization: `Bearer ${pat}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().findings).toEqual([]);
  });

  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/me/integrity" });
    expect(res.statusCode).toBe(401);
  });

  it("returns 502 naming the failing endpoint when a sub-request fails", async () => {
    const real = app.inject.bind(app);
    // The handler calls `app.inject` for each sub-request; the outer request goes through `real`.
    const spy = vi
      .spyOn(app, "inject")
      .mockImplementation(((opts: { url?: string }) =>
        opts.url === "/networth"
          ? Promise.resolve({ statusCode: 500, json: () => ({}) })
          : real(opts as never)) as never);
    const res = await real({ method: "GET", url: "/me/integrity", headers: l.headers });
    spy.mockRestore();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({
      error: "integrity_collect_failed",
      detail: "/networth -> 500",
    });
  });

  it("surfaces a finding when the data is inconsistent", async () => {
    const real = app.inject.bind(app);
    // Corrupt only the /networth response the handler sees: its total no longer equals the sum
    // of the portfolios, so NW_SUM_PORTFOLIOS (and the composition rule) must name it.
    const spy = vi.spyOn(app, "inject").mockImplementation((async (opts: { url?: string }) => {
      const res = await real(opts as never);
      if (opts.url !== "/networth") return res;
      const body = res.json();
      return { statusCode: res.statusCode, json: () => ({ ...body, netWorth: "1" }) };
    }) as never);
    const res = await real({ method: "GET", url: "/me/integrity", headers: l.headers });
    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const rules = (res.json().findings as { rule: string }[]).map((f) => f.rule);
    expect(rules).toContain("NW_SUM_PORTFOLIOS");
  });
});

describe("GET /me/integrity/last", () => {
  const last = (headers: Record<string, string>) =>
    app.inject({ method: "GET", url: "/me/integrity/last", headers });
  const run = (headers: Record<string, string>) =>
    app.inject({ method: "GET", url: "/me/integrity", headers });
  const rows = async () => (await app.db.select().from(integrityResults)).length;
  let a: LoadedLedger;
  let b: LoadedLedger;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(eurBasic.asOf) });
    a = await loadLedger(app, sign, { ...eurBasic, name: "last-a" });
    b = await loadLedger(app, sign, { ...eurBasic, name: "last-b" });
  }, 60_000);

  it("is 204 with no body before the checks ever ran", async () => {
    const res = await last(a.headers);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
  });

  it("serves the stored report without running the checks", async () => {
    const ran = (await run(a.headers)).json();
    vi.mocked(collectBodies).mockClear();
    const res = await last(a.headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(ran);
    expect(collectBodies).not.toHaveBeenCalled();
  });

  it("keeps one row per user: a second run replaces the first", async () => {
    const before = await rows();
    vi.setSystemTime(new Date(new Date(eurBasic.asOf).getTime() + 60_000));
    const second = (await run(a.headers)).json();
    expect((await last(a.headers)).json()).toEqual(second);
    expect(second.checkedAt).toBe(new Date().toISOString());
    expect(await rows()).toBe(before);
  });

  it("leaves the stored result alone when a run cannot collect", async () => {
    const stored = (await last(a.headers)).json();
    vi.mocked(collectBodies).mockRejectedValueOnce(new Error("/networth -> 500"));
    expect((await run(a.headers)).statusCode).toBe(502);
    expect((await last(a.headers)).json()).toEqual(stored);
  });

  it("still answers a run whose result cannot be stored, logging no amounts", async () => {
    const stored = (await last(a.headers)).json();
    const insert = app.db.insert.bind(app.db);
    // Only the result's upsert fails, with the parameters quoted as a failed query quotes them.
    const spy = vi.spyOn(app.db, "insert").mockImplementation(((table: unknown) =>
      table === integrityResults
        ? {
            values: () => ({
              onConflictDoUpdate: () =>
                Promise.reject(new Error("Failed query, params: 98765.4321")),
            }),
          }
        : insert(table as never)) as never);
    logLines.length = 0;
    const res = await run(a.headers);
    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ findings: [], rulesRun: Object.keys(RULES) });
    const warning = logLines.find((line) => line.includes("integrity result not stored"));
    expect(warning).toContain('"errName":"Error"');
    expect(logLines.join("")).not.toContain("98765.4321");
    expect((await last(a.headers)).json()).toEqual(stored);
  });

  it("never returns another user's report", async () => {
    expect((await last(b.headers)).statusCode).toBe(204);
  });

  it("is readable with a read-scoped personal access token", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: a.headers,
      payload: { name: "integrity-last", scope: "read" },
    });
    const res = await last({ authorization: `Bearer ${created.json().token as string}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual((await last(a.headers)).json());
  });

  it("requires authentication", async () => {
    expect((await last({})).statusCode).toBe(401);
  });
});

describe("GET /me/integrity on degraded data", () => {
  it("still reports no findings: exclusions are disclosed, not inconsistent", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(degraded.asOf) });
    const d = await loadLedger(app, sign, degraded);
    const res = await app.inject({ method: "GET", url: "/me/integrity", headers: d.headers });
    expect(res.statusCode).toBe(200);
    expect(res.json().findings).toEqual([]);
  });
});

describe("the api-client's integrity types", () => {
  // Compile-time (checked by `tsc`, a no-op at runtime): the client's hand-maintained types must
  // describe exactly what the route serializes. A renamed or added field on either side fails
  // `npm run typecheck` here instead of drifting silently.
  it("have the same fields as the payload the route returns", () => {
    expectTypeOf<keyof IntegrityFinding>().toEqualTypeOf<keyof Finding>();
    expectTypeOf<keyof IntegrityAbstention>().toEqualTypeOf<keyof Abstention>();
    expectTypeOf<Finding>().toExtend<IntegrityFinding>();
    expectTypeOf<Abstention>().toExtend<IntegrityAbstention>();
  });
});
