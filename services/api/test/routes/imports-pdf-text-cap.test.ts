import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import type { ParsedTransaction } from "@portfolio/schema";

// Mock the PDF text extractor so the uploaded PDF's text layer is a DKB-signed
// document longer than the deterministic parsers accept. Kept in its own file so
// this mock never leaks into the other route tests.
const DKB_OVER_CAP_TEXT =
  "Frau Max Mustermann Depotnummer 999999001 Kundennummer 0000000000 Abrechnungsnr. " +
  "11111111111 Datum 12.12.2025 Dividendengutschrift Nominale Wertpapierbezeichnung ISIN " +
  "(WKN) Stück 1 MICROSOFT CORP. REGISTERED SHARES DL-,00000625 US5949181045 (870747) " +
  "Devisenkurs EUR / USD 1,1777 Dividende pro Stück 0,91 USD Dividendengutschrift 0,91 USD " +
  "0,77+ EUR Einbehaltene Quellensteuer 15 % auf 0,91 USD 0,12- EUR Ausmachender Betrag " +
  "0,65+ EUR Wertstellung 12.12.2025 BLZ 120 300 00 (BIC BYLADEM1001). " +
  "x".repeat(200_001);

vi.mock("../../src/services/parsers/pdf-text.js", () => ({
  extractPdfText: async () => DKB_OVER_CAP_TEXT,
}));

const { buildApp } = await import("../../src/app.js");
const { closeDb } = await import("../../src/db/client.js");
import type { ScreenshotParser } from "../../src/services/parsers/types.js";

const ISSUER = "https://auth.test/o/p/";
const AUDIENCE = "portfolio-tracker";

const VISION_DRAFT = {
  assetClass: "equity",
  action: "dividend",
  isin: "US5949181045",
  name: "Vision Fallback Draft",
  quantity: "0",
  unit: "shares",
  price: "0.65",
  fees: "0",
  currency: "EUR",
  executedAt: new Date("2025-12-12T00:00:00.000Z"),
  confidence: 0.9,
} satisfies ParsedTransaction;

const visionParser: ScreenshotParser = {
  name: "test-vision",
  isConfigured: () => true,
  parse: async () => ({ drafts: [VISION_DRAFT], contracts: [] }),
};

function pdfPart(buf: Buffer, filename = "over-cap.pdf") {
  const boundary = "----PdfTextCapTestBoundary";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`,
    ),
    buf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, payload };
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

describe("PDF text length cap falls back to the vision parser", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    app = await buildApp({ authKey: kp.publicKey, screenshotParser: visionParser });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
  });

  it("skips the deterministic DKB parser for an over-cap text and returns the vision drafts", async () => {
    const t = await token("pdf-text-cap");
    const form = pdfPart(Buffer.from("%PDF-1.4 (content irrelevant — extractor is mocked)"));
    const res = await app.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...form.headers },
      payload: form.payload,
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.parser).toBe("test-vision");
    expect(body.drafts).toHaveLength(1);
    expect(body.drafts[0]).toMatchObject({
      name: "Vision Fallback Draft",
      isin: "US5949181045",
      action: "dividend",
      price: "0.65",
    });
  });
});
