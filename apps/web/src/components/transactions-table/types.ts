import {
  ScanLine,
  FileSpreadsheet,
  PencilLine,
  Landmark,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowRightLeft,
  ArrowLeftRight,
  Coins,
  Gem,
  Split,
  GitMerge,
  Scale,
  Gift,
  PiggyBank,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { sourceRank } from "@portfolio/schema";
import type { SourceSummary, TransactionStatus } from "@portfolio/api-client";

export const SOURCE_ICON: Record<string, LucideIcon> = {
  screenshot: ScanLine,
  csv: FileSpreadsheet,
  manual: PencilLine,
  pytr: Landmark,
  pdf: FileSpreadsheet,
  ibkr: Landmark,
};

export const TYPE_ICON: Record<string, { icon: LucideIcon }> = {
  buy: { icon: ArrowDownToLine },
  savings_plan: { icon: ArrowDownToLine },
  sell: { icon: ArrowUpFromLine },
  dividend: { icon: Coins },
  coupon: { icon: Coins },
  deposit: { icon: ArrowDownCircle },
  interest: { icon: ArrowDownCircle },
  bonus_cash: { icon: ArrowDownCircle },
  loan_drawdown: { icon: ArrowDownCircle },
  withdrawal: { icon: ArrowUpCircle },
  fee: { icon: ArrowUpCircle },
  tax: { icon: ArrowUpCircle },
  loan_repayment: { icon: ArrowUpCircle },
  bonus: { icon: Gem },
  rights: { icon: Gem },
  split: { icon: Split },
  transfer_in: { icon: ArrowRightLeft },
  transfer_out: { icon: ArrowLeftRight },
  merger: { icon: GitMerge },
  adjustment: { icon: Scale },
};

export const KIND_ICON: Record<string, { icon: LucideIcon }> = {
  saveback: { icon: Gift },
  roundup: { icon: PiggyBank },
  crypto_bonus: { icon: Sparkles },
  reinvestment: { icon: RefreshCw },
};

export function sourceTypesFor(tx: TxRow): string[] {
  const types = (tx.sources ?? []).map((s) => s.sourceType).filter(Boolean);
  if (types.length === 0) return [tx.source];
  // Array.prototype.sort is stable, so equal ranks keep the API's attach order.
  return [...new Set(types)].sort((a, b) => sourceRank(a) - sourceRank(b));
}

export interface TxRow {
  id: string;
  portfolioId: string;
  portfolioName?: string;
  type: string;
  quantity: string;
  price: string;
  fees: string;
  tax?: string | null;
  fxRate?: string | null;
  perShare?: string | null;
  shares?: string | null;
  nativeCurrency?: string | null;
  grossNative?: string | null;
  sharesEstimated?: boolean;
  currency: string;
  displayRate?: string | null;
  /** No FX rate into the display currency: shown native, no displayRate (audit B2). */
  fxMissing?: boolean;
  displayCurrency?: string | null;
  executedAt: string;
  source: string;
  /** The cicilan loan a loan_repayment belongs to, and the installment it settles. */
  loanId?: string | null;
  installmentN?: number | null;
  idReinvested?: boolean;
  instrument: {
    symbol?: string | null;
    name?: string | null;
    displayName?: string | null;
    assetClass?: string | null;
    unit?: string | null;
  } | null;
  instrumentId?: string | null;
  description?: string | null;
  tags?: string[] | null;
  kind?: string | null;
  hasDocument?: boolean;
  externalId?: string | null;
  hasFullTaxDetail?: boolean;
  sources?: SourceSummary[];
  status?: TransactionStatus;
  needsReview?: boolean;
  /** The import the row was written from; null for a row entered directly. */
  importId?: string | null;
  /** The row came from an assistant proposal (set by the transaction lists). */
  viaAssistant?: true;
}
