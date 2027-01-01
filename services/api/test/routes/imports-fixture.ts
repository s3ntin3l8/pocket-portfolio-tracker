import type { buildApp } from "../../src/app.js";
import type { ParsedGoldContract, ParsedTransaction } from "@portfolio/schema";
import type { ScreenshotParser } from "../../src/services/parsers/types.js";

/** PNG magic bytes, so a fixture with an arbitrary body still sniffs as a PNG. */
export const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function pngBytes(body: string | Buffer): Buffer {
  return Buffer.concat([PNG_MAGIC, typeof body === "string" ? Buffer.from(body) : body]);
}

/**
 * Build a raw multipart/form-data Buffer for a screenshot/PDF import.
 * Returns `{ headers, payload }` compatible with `app.inject()`.
 * Avoids the `form-auto-content` ESM/CJS interop issue under NodeNext resolution.
 */
export function screenshotPart(buf: Buffer, contentType: string, filename = "upload") {
  const boundary = "----PortfolioTestBoundary";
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

// Mock parser so the screenshot flow is hermetic (no Anthropic/Gemini/OpenRouter call).
export function mockParser(
  drafts: ParsedTransaction[],
  configured = true,
  contracts: ParsedGoldContract[] = [],
): ScreenshotParser {
  return {
    name: "mock",
    isConfigured: () => configured,
    parse: async () => ({ drafts, contracts }),
  };
}

export const GOLD_DRAFT = {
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
} satisfies ParsedTransaction;

export const ISSUER = "https://auth.test/o/p/";
export const AUDIENCE = "portfolio-tracker";

export type App = Awaited<ReturnType<typeof buildApp>>;

export const auth = (t: string) => ({ authorization: `Bearer ${t}` });

export const CSV = `date,action,assetClass,ticker,name,quantity,unit,price,fees,currency
2026-01-15,buy,equity,BBCA,Bank Central Asia,100,shares,9500,0,IDR`;

// A DKB Girokonto Umsatzliste (anonymised): a savings-plan buy, a dividend, a cash
// deposit and a cash withdrawal — the four row kinds the parser must classify.
export const DKB_GIRO_CSV = [
  '"Girokonto";"DE78120300001066505387"',
  '"Zeitraum:";"01.01.2026 - 15.06.2026"',
  '""',
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
  '"15.06.26";"12.06.26";"Gebucht";"DKB AG";"Max Mustermann";"Depot 0506740786 Wertpapierertrag 12.06.2026 000066336002660 WKN 870747 MICROSOFT    DL-,00000625 ISIN US5949181045";"Eingang";"0000000000";"0,67";"";"";""',
  '"08.06.26";"09.06.26";"Gebucht";"Max Mustermann";"DKB AG";"Depot 0506740786 Wertp.Abrechn. 05.06.2026 000006520078300 WKN A2H9Q0 Gesch.Art KV AIS-A.CO.MSCI E.M.UETFDRD ISIN LU1737652583 Ihr Wertpapier-Sparplan Preis       74,50600000 EUR Stück           0,3355";"Ausgang";"0000000000";"-25";"";"";""',
  '"01.06.26";"01.06.26";"Gebucht";"Erika Mustermann";"FRAU MAX MUSTERMANN";"Sparplan";"Eingang";"DE69120300001053487276";"75";"";"";""',
  '"13.04.26";"11.04.26";"Gebucht";"Max Mustermann";"Erika Mustermann";"Übertrag";"Ausgang";"DE15100123450587698301";"-509,59";"";"";""',
].join("\n");
