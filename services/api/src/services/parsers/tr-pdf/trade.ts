import type { ParsedTransaction, TaxComponents } from "@portfolio/schema";
import { toDecimalSafe } from "../../../lib/decimal-safe.js";
import { collapse } from "../shared.js";
import { TR_ISIN_LABELED_RE } from "./detect.js";
import {
  parseGerman,
  parseTrDate,
  pushDraft,
  extractBuchung,
  type TrPdfResult,
} from "./helpers.js";

function tradeAction(text: string): {
  action: ParsedTransaction["action"];
  kind: string | undefined;
} {
  if (/Sparplanausführung|SPARPLAN/.test(text)) {
    return { action: "savings_plan", kind: undefined };
  }
  if (/Saveback/.test(text)) {
    return { action: "savings_plan", kind: "saveback" };
  }
  if (/Round[- ]?up/.test(text)) {
    return { action: "buy", kind: "roundup" };
  }
  if (/\bSELL\b|\bVerkauf\b/.test(text)) {
    return { action: "sell", kind: undefined };
  }
  if (/\bKauf\b|\bBUY\b/.test(text)) {
    return { action: "buy", kind: undefined };
  }
  return { action: "buy", kind: undefined };
}

function extractVenue(text: string): string | undefined {
  const m =
    text.match(/an der ([A-Za-z &]{1,120}(?:Exchange|AG[^.]{0,160})?)/)?.[1]?.trim() ??
    text.match(/bei ([A-Za-z &]{1,120}?(?:AG|GmbH)[^.]{0,160})\./)?.[1]?.trim();
  return m ? collapse(m) : undefined;
}

export function parseTrTrade(text: string): TrPdfResult {
  const drafts: ParsedTransaction[] = [];
  const errors: { line: number; message: string }[] = [];

  const depot = text.match(/\bDEPOT\s+(\d+)/)?.[1] ?? null;
  const orderRef =
    text.match(/\bAUFTRAG\s+([a-fA-F0-9-]+)/)?.[1] ??
    text.match(/\bORDER\s+([a-fA-F0-9-]+)/)?.[1] ??
    null;
  const ausfuehrung = text.match(/\bAUSFÜHRUNG\s+([a-fA-F0-9-]+)/)?.[1] ?? null;
  const headerDateStr = text.match(/\bDATUM\s+(\d{2}\.\d{2}\.\d{4})/)?.[1];
  const headerDate = parseTrDate(headerDateStr);

  // Bound the Übersicht section: it is only scanned for action keywords and venue, and a
  // crafted PDF without a boundary marker would otherwise hand extractVenue the whole text.
  const ubersichtHeader = /ÜBERSICHT\s+/.exec(text);
  let ubersichtM = "";
  if (ubersichtHeader) {
    const start = ubersichtHeader.index + ubersichtHeader[0].length;
    const rest = text.slice(start, start + 2000);
    const boundary = rest.search(/POSITION|ABRECHNUNG|BUCHUNG/);
    ubersichtM = boundary === -1 ? rest : rest.slice(0, boundary);
  }
  const { action, kind } = tradeAction(text + " " + ubersichtM);
  const venue = extractVenue(ubersichtM);

  const isin = text.match(TR_ISIN_LABELED_RE)?.[1];
  let name: string | undefined;
  if (isin) {
    // The old greedy `.*` picked the LAST `BETRAG` followed within 120 non-colon
    // characters by `ISIN: <isin>`. Walk backwards from the last `BETRAG` with a sticky
    // body regex instead, keeping the same choice in linear time.
    const body = new RegExp(`\\s+([^:]{1,120}?)\\s*ISIN:\\s+${isin}`, "y");
    for (
      let at = text.lastIndexOf("BETRAG");
      at !== -1;
      at = at > 0 ? text.lastIndexOf("BETRAG", at - 1) : -1
    ) {
      body.lastIndex = at + "BETRAG".length;
      const m = body.exec(text);
      if (m) {
        name = collapse(m[1]);
        break;
      }
    }
  }

  const qtyM = text.match(/([0-9][0-9.,]{0,19})\s+Stk\./);
  const quantity = parseGerman(qtyM?.[1]);

  let price: string | null = null;
  let gross: string | null = null;
  if (qtyM) {
    const afterQty = text.slice(text.indexOf(qtyM[0]) + qtyM[0].length);
    const euros = [...afterQty.matchAll(/([0-9][0-9.,]{0,19})\s+EUR/g)].map((m) => m[1]);
    price = parseGerman(euros[0]);
    gross = parseGerman(euros[1]);
  }

  const fremdkostenM = text.match(/Fremdkostenzuschlag\s+(-?[\d.,]{1,20})\s+EUR/);
  const fees = fremdkostenM ? (parseGerman(fremdkostenM[1].replace("-", "")) ?? "0") : "0";

  const taxLine = (label: string): string | null =>
    parseGerman(
      text
        .match(new RegExp(`${label}(?:\\s+Optimierung)?\\s+(-?[\\d.,]{1,20})\\s+EUR`))?.[1]
        ?.replace("-", ""),
    );
  const kapst = taxLine("Kapitalertrags?steuer");
  const solz = taxLine("Solidaritätszuschlag");
  const kirche = taxLine("Kirchensteuer");

  const buchung = extractBuchung(text);
  const net = buchung.amountRaw ? parseGerman(buchung.amountRaw.replace(/^-/, "")) : undefined;
  const settlementDate = buchung.date ?? headerDate;

  const isOptimierung = /(?:Kapitalertrags?steuer|Solidaritätszuschlag)\s+Optimierung/.test(text);
  // Decimal throughout (audit B12) — these become the stored `tax`/`taxComponents`.
  const compSum = toDecimalSafe(kapst).add(toDecimalSafe(solz)).add(toDecimalSafe(kirche));
  let tax: string | undefined;
  const taxComponents: TaxComponents = {};
  if (action === "sell" && isOptimierung) {
    const signed =
      gross != null && net != null
        ? toDecimalSafe(gross).sub(toDecimalSafe(fees)).sub(toDecimalSafe(net))
        : compSum.neg();
    if (signed.abs().gte("0.005")) {
      tax = signed.toFixed(2);
      const sgn = signed.isNeg() ? -1 : 1;
      const sign = (v: string | null): string | null =>
        v && toDecimalSafe(v).gt(0) ? toDecimalSafe(v).mul(sgn).toFixed(2) : null;
      const k = sign(kapst);
      const s = sign(solz);
      const ki = sign(kirche);
      if (k) taxComponents.kapitalertragsteuer = k;
      if (s) taxComponents.solidaritaetszuschlag = s;
      if (ki) taxComponents.kirchensteuer = ki;
    }
  } else if (compSum.gt(0)) {
    tax = compSum.toFixed(2);
    if (kapst && toDecimalSafe(kapst).gt(0)) taxComponents.kapitalertragsteuer = kapst;
    if (solz && toDecimalSafe(solz).gt(0)) taxComponents.solidaritaetszuschlag = solz;
    if (kirche && toDecimalSafe(kirche).gt(0)) taxComponents.kirchensteuer = kirche;
  }

  const externalId = ausfuehrung ? `tr:exec:${ausfuehrung}` : undefined;

  pushDraft(
    {
      action,
      kind: kind ?? undefined,
      isin: isin ?? undefined,
      name: name ?? undefined,
      quantity: quantity ?? "",
      unit: "shares" as const,
      price: price ?? "",
      executedPrice: price ?? undefined,
      fees,
      total: net ?? undefined,
      tax,
      taxComponents: Object.keys(taxComponents).length > 0 ? taxComponents : undefined,
      venue: venue ?? undefined,
      currency: "EUR",
      executedAt: settlementDate ?? undefined,
      externalId,
      orderRef: orderRef ?? undefined,
      confidence: 1,
    },
    drafts,
    errors,
  );

  return { drafts, errors, accountNumber: depot };
}
