import { collapse, MAX_PDF_PARSER_TEXT_CHARS } from "./shared.js";
import { detectTrPdf } from "./tr-pdf/detect.js";
import { parseTrTrade } from "./tr-pdf/trade.js";
import { parseTrDividend } from "./tr-pdf/dividend.js";
import { parseTrInterest } from "./tr-pdf/interest.js";
import { parseTrTaxOptimization } from "./tr-pdf/tax-optimization.js";
import { type TrPdfResult } from "./tr-pdf/helpers.js";

export { detectTrPdf };
export type { TrPdfResult };

export function parseTrPdf(rawText: string): TrPdfResult {
  if (rawText.length > MAX_PDF_PARSER_TEXT_CHARS) {
    return {
      drafts: [],
      errors: [
        {
          line: 1,
          message: `PDF text exceeds parser limit (${MAX_PDF_PARSER_TEXT_CHARS} characters)`,
        },
      ],
      accountNumber: null,
    };
  }
  const text = collapse(rawText);
  if (/STEUERLICHE OPTIMIERUNG/i.test(text)) return parseTrTaxOptimization(text);
  if (/\b(?:WAHL)?DIVIDENDE\b|\bAUSSCHÜTTUNG\b/.test(text)) return parseTrDividend(text);
  if (/ABRECHNUNG ZINSEN/.test(text)) return parseTrInterest(text);
  return parseTrTrade(text);
}
