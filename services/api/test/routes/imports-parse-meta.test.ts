import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import type { ScreenshotParser } from "../../src/services/parsers/types.js";
import { pngBytes } from "./imports-fixture.js";

const ISSUER = "https://auth.test/o/p/";
const AUDIENCE = "portfolio-tracker";

const CSV = `date,action,assetClass,ticker,name,quantity,unit,price,fees,currency
2026-01-15,buy,equity,BBCA,Bank Central Asia,100,shares,9500,0,IDR`;

const DKB_ACCOUNT = "DE78120300001066505387"; // pragma: allowlist secret
const DKB_GIRO_CSV = [
  `"Girokonto";"${DKB_ACCOUNT}"`,
  '"Zeitraum:";"01.01.2026 - 15.06.2026"',
  '""',
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
  '"01.06.26";"01.06.26";"Gebucht";"Erika Mustermann";"FRAU MAX MUSTERMANN";"Sparplan";"Eingang";"DE69120300001053487276";"75";"";"";""', // pragma: allowlist secret
].join("\n");

const visionParser: ScreenshotParser = {
  name: "mock",
  isConfigured: () => true,
  parse: async () => ({
    drafts: [
      {
        assetClass: "gold",
        action: "buy",
        name: "Antam Gold",
        quantity: "5",
        unit: "grams",
        price: "1150000",
        fees: "0",
        currency: "IDR",
        executedAt: new Date("2026-02-08T00:00:00.000Z"),
        confidence: 0.9,
      },
    ],
    contracts: [],
  }),
};

function multipart(t: string, buf: Buffer, fields: Record<string, string> = {}) {
  const boundary = "----ParseMetaBoundary";
  const parts = Object.entries(fields).map(
    ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
  );
  const payload = Buffer.concat([
    Buffer.from(parts.join("")),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    buf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    headers: { ...auth(t), "content-type": `multipart/form-data; boundary=${boundary}` },
    payload,
  };
}

type App = Awaited<ReturnType<typeof buildApp>>;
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
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function depot(t: string, name: string, extra: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR", ...extra },
  });
  return res.json().id as string;
}

async function listImports(t: string, qs = "") {
  const res = await app.inject({ method: "GET", url: `/imports${qs}`, headers: auth(t) });
  return res;
}

describe("import parse responses: source, depot, PATCH, batch filter", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey, screenshotParser: visionParser });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("names the parser and broker, and the tag equals what GET /imports lists", async () => {
    const t = await token("meta-source");
    const generic = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(generic.statusCode).toBe(201);
    expect(generic.json().parser).toBe("csv");
    expect(generic.json().detectedBroker).toBeNull();

    const dkb = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV },
    });
    expect(dkb.json().parser).toBe("dkb");
    expect(dkb.json().detectedBroker).toBe("DKB");

    const listed = (await listImports(t)).json() as { id: string; parser: string }[];
    for (const r of [generic.json(), dkb.json()]) {
      expect(listed.find((i) => i.id === r.importId)!.parser).toBe(r.parser);
    }

    const shot = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      ...multipart(t, pngBytes("png-bytes-1")),
    });
    expect(shot.statusCode).toBe(201);
    expect(shot.json().parser).toBe("mock");
    expect(shot.json().detectedBroker).toBeNull();
  });

  it("a duplicate upload names the import it matched", async () => {
    const t = await token("meta-dup");
    const first = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV },
    });
    const again = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV },
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().alreadyExists).toBe(true);
    expect(again.json().existingImport.id).toBe(first.json().importId);
    expect(again.json().existingImport.status).toBe("draft");
    expect(typeof again.json().existingImport.createdAt).toBe("string");
    expect(again.json().parser).toBe("dkb");
    expect(again.json().detectedBroker).toBe("DKB");

    const buf = pngBytes("png-bytes-dup");
    const s1 = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      ...multipart(t, buf),
    });
    const s2 = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      ...multipart(t, buf),
    });
    expect(s2.json().alreadyExists).toBe(true);
    expect(s2.json().existingImport.id).toBe(s1.json().importId);
  });

  it("stores a requested depot (query or multipart field); another user's depot is a 404", async () => {
    const t = await token("meta-depot");
    const other = await token("meta-depot-other");
    const mine = await depot(t, "Mine");
    const theirs = await depot(other, "Theirs");

    const csv = await app.inject({
      method: "POST",
      url: `/imports/csv?portfolioId=${mine}`,
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(csv.statusCode).toBe(201);
    expect(csv.json().portfolioId).toBe(mine);
    expect(csv.json().matchedPortfolioId).toBeNull();

    const shot = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      ...multipart(t, pngBytes("png-depot"), { portfolioId: mine }),
    });
    expect(shot.json().portfolioId).toBe(mine);

    const listed = (await listImports(t)).json() as { id: string; portfolioId: string | null }[];
    expect(listed.find((i) => i.id === csv.json().importId)!.portfolioId).toBe(mine);
    expect(listed.find((i) => i.id === shot.json().importId)!.portfolioId).toBe(mine);

    const stolen = await app.inject({
      method: "POST",
      url: `/imports/csv?portfolioId=${theirs}`,
      headers: auth(t),
      payload: { content: `${CSV}\n# other` },
    });
    expect(stolen.statusCode).toBe(404);
    expect(stolen.json().error).toBe("portfolio_not_found");
    const stolenShot = await app.inject({
      method: "POST",
      url: `/imports/screenshot?portfolioId=${theirs}`,
      ...multipart(t, pngBytes("png-stolen")),
    });
    expect(stolenShot.statusCode).toBe(404);
    expect(((await listImports(t)).json() as unknown[]).length).toBe(listed.length);

    const bad = await app.inject({
      method: "POST",
      url: "/imports/csv?portfolioId=nope",
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("a parser's own account match wins over the requested depot", async () => {
    const t = await token("meta-match");
    const matched = await depot(t, "DKB", { accountNumber: DKB_ACCOUNT });
    const requested = await depot(t, "Other", { accountNumber: "DE00111122223333444455" });
    const res = await app.inject({
      method: "POST",
      url: `/imports/csv?portfolioId=${requested}`,
      headers: auth(t),
      payload: { content: DKB_GIRO_CSV },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().matchedPortfolioId).toBe(matched);
    expect(res.json().portfolioId).toBe(matched);
    const listed = (await listImports(t)).json() as { id: string; portfolioId: string | null }[];
    expect(listed.find((i) => i.id === res.json().importId)!.portfolioId).toBe(matched);
  });

  it("PATCH /imports/:id changes a draft's depot only", async () => {
    const t = await token("meta-patch");
    const other = await token("meta-patch-other");
    const a = await depot(t, "A");
    const b = await depot(t, "B");
    const foreign = await depot(other, "Foreign");
    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv?portfolioId=${a}`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();

    const ok = await app.inject({
      method: "PATCH",
      url: `/imports/${imp.importId}`,
      headers: auth(t),
      payload: { portfolioId: b },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().id).toBe(imp.importId);
    expect(ok.json().portfolioId).toBe(b);
    expect(ok.json().status).toBe("draft");
    // drafts untouched
    const detail = (
      await app.inject({ method: "GET", url: `/imports/${imp.importId}`, headers: auth(t) })
    ).json();
    expect(detail.portfolioId).toBe(b);
    expect(detail.drafts).toHaveLength(1);

    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/imports/${imp.importId}`,
          headers: auth(t),
          payload: { portfolioId: foreign },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/imports/${imp.importId}`,
          headers: auth(other),
          payload: { portfolioId: foreign },
        })
      ).statusCode,
    ).toBe(404);

    // confirmed → 409
    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: b, transactions: detail.drafts },
    });
    expect(confirm.statusCode).toBe(201);
    const late = await app.inject({
      method: "PATCH",
      url: `/imports/${imp.importId}`,
      headers: auth(t),
      payload: { portfolioId: a },
    });
    expect(late.statusCode).toBe(409);
    expect(late.json().error).toBe("import_not_draft");
  });

  it("a read-scoped PAT is refused on PATCH /imports/:id", async () => {
    const t = await token("meta-pat");
    const a = await depot(t, "A");
    const imp = (
      await app.inject({
        method: "POST",
        url: "/imports/csv",
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "read", scope: "read" },
    });
    const pat = minted.json().token as string;
    const res = await app.inject({
      method: "PATCH",
      url: `/imports/${imp.importId}`,
      headers: { authorization: `Bearer ${pat}` },
      payload: { portfolioId: a },
    });
    expect(res.statusCode).toBe(403);
    const parse = await app.inject({
      method: "POST",
      url: "/imports/csv",
      headers: { authorization: `Bearer ${pat}` },
      payload: { content: `${CSV}\n# pat` },
    });
    expect(parse.statusCode).toBe(403);
  });

  it("GET /imports?batchId= returns only that batch; a bad uuid is a 400", async () => {
    const t = await token("meta-batch");
    const batchA = crypto.randomUUID();
    const batchB = crypto.randomUUID();
    const ids: Record<string, string[]> = { a: [], b: [] };
    for (const [key, batch, n] of [
      ["a", batchA, 2],
      ["b", batchB, 1],
    ] as const) {
      for (let i = 0; i < n; i++) {
        const r = await app.inject({
          method: "POST",
          url: `/imports/csv?batchId=${batch}`,
          headers: auth(t),
          payload: { content: `${CSV}\n# ${key}${i}` },
        });
        ids[key]!.push(r.json().importId);
      }
    }
    const res = await listImports(t, `?batchId=${batchA}`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as { id: string }[]).map((r) => r.id).sort()).toEqual([...ids.a!].sort());
    expect((await listImports(t, "?batchId=not-a-uuid")).statusCode).toBe(400);
    expect((await listImports(t, `?batchId=${crypto.randomUUID()}`)).json()).toEqual([]);
  });
});
