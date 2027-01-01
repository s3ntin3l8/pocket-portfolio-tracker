import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { documents, screenshotImports } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { shortHash } from "../../src/services/parsers/hash.js";
import { closeDb } from "../../src/db/client.js";
import { parsedGoldContractSchema } from "@portfolio/schema";
import {
  screenshotPart,
  pngBytes,
  mockParser,
  GOLD_DRAFT,
  ISSUER,
  AUDIENCE,
  auth,
  type App,
} from "./imports-fixture.js";

describe("screenshot import → confirm flow", () => {
  let ssApp: App;
  let ssKey: CryptoKey;
  const parsedMimeTypes: string[] = [];

  async function ssToken(sub: string) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(ssKey);
  }

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    ssKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    const baseParser = mockParser([GOLD_DRAFT]);
    ssApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: {
        ...baseParser,
        parse: async (image, log) => {
          parsedMimeTypes.push(image.mimeType);
          return baseParser.parse(image, log);
        },
      },
    });
  });

  afterAll(async () => {
    await ssApp.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
  });

  it("parses a screenshot into a draft, confirms it, and records source=screenshot", async () => {
    const t = await ssToken("ss-user");
    const portfolioId = (
      await ssApp.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Gold", baseCurrency: "IDR" },
      })
    ).json().id;

    const form = screenshotPart(pngBytes("fake-png"), "image/png", "fake.png");
    const imp = await ssApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].assetClass).toBe("gold");

    const confirm = await ssApp.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);
    expect(confirm.json().confirmed).toBe(1);
    expect(confirm.json().transactions[0].source).toBe("screenshot");
  });

  it("recognises a screenshot stored under the legacy 32-bit hash", async () => {
    const t = await ssToken("ss-legacy-hash");
    const buf = pngBytes("legacy-png");
    const upload = () => {
      const form = screenshotPart(buf, "image/png", "legacy.png");
      return ssApp.inject({
        method: "POST",
        url: "/imports/screenshot",
        headers: { ...auth(t), ...form.headers },
        payload: form.payload,
      });
    };
    const { importId } = (await upload()).json();
    await ssApp.db
      .update(screenshotImports)
      .set({ contentHash: shortHash(buf.toString("base64")) })
      .where(eq(screenshotImports.id, importId));

    const again = await upload();
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ importId, alreadyExists: true });
  });

  it("accepts a PDF document and rejects an unsupported media type", async () => {
    const t = await ssToken("ss-pdf-user");
    const _portfolioId = (
      await ssApp.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "PDF", baseCurrency: "IDR" },
      })
    ).json().id;

    const pdfForm = screenshotPart(Buffer.from("%PDF-1.4 fake"), "application/pdf", "stmt.pdf");
    const pdf = await ssApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...pdfForm.headers },
      payload: pdfForm.payload,
    });
    expect(pdf.statusCode).toBe(201);
    expect(pdf.json().drafts).toHaveLength(1);

    const badForm = screenshotPart(Buffer.from("not-an-image"), "text/plain", "bad.txt");
    const bad = await ssApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...badForm.headers },
      payload: badForm.payload,
    });
    expect(bad.statusCode).toBe(415);
  });

  it("rejects SVG bytes declared as image/svg+xml with 415", async () => {
    const t = await ssToken("ss-svg-user");
    const form = screenshotPart(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      "image/svg+xml",
      "x.svg",
    );
    const res = await ssApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().error).toBe("unsupported_media_type");
  });

  it("sniffs PNG bytes declared as image/jpeg and stores the sniffed type on the receipt", async () => {
    const t = await ssToken("ss-sniff-user");
    parsedMimeTypes.length = 0;
    const form = screenshotPart(pngBytes("actually-a-png"), "image/jpeg", "mislabeled.jpg");
    const res = await ssApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(201);
    expect(parsedMimeTypes).toEqual(["image/png"]);
    const { importId } = res.json() as { importId: string };
    const [doc] = await ssApp.db
      .select({ mimeType: documents.mimeType })
      .from(documents)
      .where(eq(documents.importId, importId));
    expect(doc?.mimeType).toBe("image/png");
  });

  it("sniffs PDF bytes declared as image/png and parses them as application/pdf", async () => {
    const t = await ssToken("ss-sniff-pdf-user");
    parsedMimeTypes.length = 0;
    const form = screenshotPart(
      Buffer.from("%PDF-1.4 mislabeled-pdf"),
      "image/png",
      "mislabeled.png",
    );
    const res = await ssApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(201);
    expect(parsedMimeTypes).toEqual(["application/pdf"]);
    const { importId } = res.json() as { importId: string };
    const [doc] = await ssApp.db
      .select({ mimeType: documents.mimeType })
      .from(documents)
      .where(eq(documents.importId, importId));
    expect(doc?.mimeType).toBe("application/pdf");
  });

  it("413s when the uploaded file exceeds the 25 MB limit", async () => {
    const t = await ssToken("ss-size-user");
    // Build a buffer just over the 25 MB limit (after form encoding).
    const bigBuf = pngBytes(Buffer.alloc(26 * 1024 * 1024, 0x41)); // 26 MB of 'A' after PNG magic
    const form = screenshotPart(bigBuf, "image/png", "big.png");
    const res = await ssApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toBe("file_too_large");
  });

  // Regression test for #S3: Fastify's default 1 MB bodyLimit used to fire
  // before the multipart fileSize (25 MB) check, rejecting every realistic
  // screenshot. The route now sets bodyLimit: 30 * 1024 * 1024, so a 2 MB
  // screenshot (above the old default, well below the file cap) reaches the
  // parser and returns 201.
  it("accepts a 2 MB screenshot (Fastify bodyLimit raised to 30 MB, #S3)", async () => {
    const t = await ssToken("ss-bodylimit-user");
    // 2 MB of 'A' — well over Fastify's default 1 MB bodyLimit, well under
    // the multipart 25 MB fileSize cap. Pre-fix: 413 from bodyLimit. Post-fix:
    // 201 from the parser.
    const buf = pngBytes(Buffer.alloc(2 * 1024 * 1024, 0x41));
    const form = screenshotPart(buf, "image/png", "mid.png");
    const res = await ssApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().drafts).toHaveLength(1);
  });

  // NOTE: This test creates and closes its own app instance. Closing it fires the
  // dbPlugin.onClose hook → closeDb(), destroying the shared PGlite singleton. Any
  // subsequent test that uses ssApp (from beforeAll) will fail with "PGlite is closed".
  // Keep all ssApp-dependent tests ABOVE this one.
  it("503s when the configured parser has no key", async () => {
    const kp = await generateKeyPair("ES256");
    const inertApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: mockParser([], false),
    });
    const t = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("ss-inert")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);

    const form503 = screenshotPart(pngBytes("abc"), "image/png");
    const res = await inertApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...form503.headers },
      payload: form503.payload,
    });
    expect(res.statusCode).toBe(503);
    await inertApp.close();
  });

  it("502s with provider reason when the parser throws a vision error", async () => {
    const kp = await generateKeyPair("ES256");
    const failApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: {
        name: "mock-fail",
        isConfigured: () => true,
        parse: async () => {
          throw new Error("mock_fail_vision_error_429");
        },
      },
    });
    const t = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("ss-fail-user")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);

    const form = screenshotPart(pngBytes("fake"), "image/png");
    const res = await failApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toBe("screenshot_parse_failed");
    expect(res.json().reason).toBe("provider_error");
    expect(res.json().provider).toBe("mock-fail");
    expect(res.json().providerStatus).toBe(429);

    await failApp.close();
  });

  it("returns matchedPortfolioId when the parsed account number matches a portfolio", async () => {
    const kp = await generateKeyPair("ES256");
    const detectApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: {
        name: "mock-detect",
        isConfigured: () => true,
        parse: async () => ({
          drafts: [GOLD_DRAFT],
          contracts: [],
          accountNumber: "SID-12345678",
        }),
      },
    });
    const t = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("detect-user")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);

    // Create two portfolios; only one has the matching account number.
    const pid1 = (
      await detectApp.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Matched", baseCurrency: "IDR", accountNumber: "SID12345678" },
      })
    ).json().id;
    await detectApp.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Other", baseCurrency: "IDR" },
    });

    const detectForm = screenshotPart(pngBytes("detect-img"), "image/png", "detect.png");
    const res = await detectApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...detectForm.headers },
      payload: detectForm.payload,
    });
    expect(res.statusCode).toBe(201);
    // An account-matched screenshot is staged with the matched portfolio as the suggestion;
    // materializing it then writes the drafts into that portfolio.
    expect(res.json().materialized).toBeFalsy();
    expect(res.json().matchedPortfolioId).toBe(pid1);
    expect(res.json().suggestedPortfolioId).toBe(pid1);

    const mat = await detectApp.inject({
      method: "POST",
      url: `/imports/${res.json().importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid1 },
    });
    expect(mat.statusCode).toBe(201);
    expect(mat.json().materialized).toBe(true);

    const list = (
      await detectApp.inject({
        method: "GET",
        url: `/portfolios/${pid1}/transactions?all=1`,
        headers: auth(t),
      })
    ).json() as Array<{ status: string }>;
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((r) => r.status === "draft")).toBe(true);

    await detectApp.close();
  });

  it("matches a detected identifier against a portfolio's iban field", async () => {
    const kp = await generateKeyPair("ES256");
    const ibanApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: {
        name: "mock-iban",
        isConfigured: () => true,
        parse: async () => ({
          drafts: [GOLD_DRAFT],
          contracts: [],
          accountNumber: "DE78 1203 0000 1066 5053 87",
        }),
      },
    });
    const t = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("iban-user")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);

    // The IBAN lives only in the dedicated `iban` field; the account number is unrelated,
    // so a match here proves the detected value routed via `iban`.
    const pid = (
      await ibanApp.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: {
          name: "IBAN matched",
          baseCurrency: "EUR",
          accountNumber: "SID00000000",
          iban: "DE78120300001066505387",
        },
      })
    ).json().id;
    await ibanApp.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Other", baseCurrency: "EUR" },
    });

    const form = screenshotPart(pngBytes("iban-img"), "image/png", "iban.png");
    const res = await ibanApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().matchedPortfolioId).toBe(pid);

    await ibanApp.close();
  });

  it("returns null matchedPortfolioId when no portfolio account number matches", async () => {
    const kp = await generateKeyPair("ES256");
    const noMatchApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: {
        name: "mock-no-match",
        isConfigured: () => true,
        parse: async () => ({
          drafts: [GOLD_DRAFT],
          contracts: [],
          accountNumber: "UNKNOWN9999",
        }),
      },
    });
    const t = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("no-match-user")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);

    await noMatchApp.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Portfolio A", baseCurrency: "IDR", accountNumber: "SID11111111" },
    });

    const noMatchForm = screenshotPart(pngBytes("no-match-img"), "image/png", "stmt.png");
    const res = await noMatchApp.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...noMatchForm.headers },
      payload: noMatchForm.payload,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().matchedPortfolioId).toBeNull();

    await noMatchApp.close();
  });
});

describe("gold installment contract import → confirm → undo", () => {
  let gApp: App;
  let gKey: CryptoKey;

  // A future-dated contract: no installment is due yet, so the round-trip is
  // deterministic (0 repayments booked, liability == principal) regardless of the
  // wall clock. The repayment/now-dependent path is covered in gold-contract.test.ts.
  const CONTRACT = parsedGoldContractSchema.parse({
    provider: "GALERI24",
    contractNo: "TEST-CONTRACT-1",
    currency: "IDR",
    grams: "50",
    goldName: "LM 50 Gram",
    purchasePrice: "80243000",
    downPayment: "12036450",
    adminFee: "50000",
    discount: "1250000",
    principal: "68206550",
    marginTotal: "8858832",
    tenorMonths: 12,
    monthlyInstallment: "6422116",
    startDate: "2099-01-13",
    schedule: Array.from({ length: 12 }, (_, i) => ({
      n: i + 1,
      dueDate: `2099-${String((i % 11) + 2).padStart(2, "0")}-13`,
      pokok: "5683880",
      sewaModal: "738236",
      angsuran: "6422116",
      sisaPokok: "0",
    })),
    confidence: 0.95,
  });

  async function gToken(sub: string) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(gKey);
  }

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    gKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    gApp = await buildApp({
      authKey: kp.publicKey,
      screenshotParser: mockParser([], true, [CONTRACT]),
    });
  });

  afterAll(async () => {
    await gApp.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
  });

  it("parses a contract, confirms it to a gold holding + loan, then undoes it", async () => {
    const t = await gToken("gold-contract-user");
    const portfolioId = (
      await gApp.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Cicilan", baseCurrency: "IDR" },
      })
    ).json().id;

    const contractForm = screenshotPart(
      Buffer.from("%PDF-1.4 fake-pdf"),
      "application/pdf",
      "contract.pdf",
    );
    const imp = await gApp.inject({
      method: "POST",
      url: `/imports/screenshot`,
      headers: { ...auth(t), ...contractForm.headers },
      payload: contractForm.payload,
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts, contracts } = imp.json();
    expect(drafts).toHaveLength(0);
    expect(contracts).toHaveLength(1);
    expect(contracts[0].grams).toBe("50");

    // Confirm with the (user-reviewed) contract.
    const confirm = await gApp.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, contracts },
    });
    expect(confirm.statusCode).toBe(201);
    // 4 booking legs (buy, drawdown, admin, discount); no installments due yet.
    expect(confirm.json().confirmed).toBe(4);

    const { holdings } = (
      await gApp.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/holdings`,
        headers: auth(t),
      })
    ).json();
    expect(holdings).toHaveLength(1);
    expect(holdings[0].quantity).toBe("50");

    const summary = (
      await gApp.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary`,
        headers: auth(t),
      })
    ).json();
    expect(summary.totalLiabilities).toBe("68206550");
    // Default (purchase_price) cost basis is the G24 purchase price.
    expect(summary.holdings[0].costBasis).toBe("80243000");

    // The cost-basis toggle moves only the holding's cost basis, never net worth.
    const totalPaid = (
      await gApp.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary?costBasis=total_paid`,
        headers: auth(t),
      })
    ).json();
    expect(totalPaid.netWorth).toBe(summary.netWorth);
    expect(totalPaid.totalLiabilities).toBe(summary.totalLiabilities);
    // financing to date = admin 50,000 − discount 1,250,000 (no installments due yet).
    expect(totalPaid.holdings[0].costBasis).toBe("79043000");

    // Undo removes the legs and the loan; liability and holdings return to zero.
    const undo = await gApp.inject({
      method: "DELETE",
      url: `/imports/${importId}`,
      headers: auth(t),
    });
    expect(undo.statusCode).toBe(200);
    expect(undo.json().removed).toBe(4);

    const { holdings: afterHoldings } = (
      await gApp.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/holdings`,
        headers: auth(t),
      })
    ).json();
    expect(afterHoldings).toHaveLength(0);

    const afterSummary = (
      await gApp.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary`,
        headers: auth(t),
      })
    ).json();
    expect(afterSummary.totalLiabilities).toBe("0");
  });
});
