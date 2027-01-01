import type { ImportDraft, ImportIssue, ReviewDraft } from "@/components/import-flow/types";
import type { ReactNode } from "react";
import type { ColDef } from "@/lib/table-sort";

export type { ImportDraft, ImportIssue, ReviewDraft };

export interface ImportTargetPortfolio {
  id: string;
  name: string;
  brokerage: string | null;
  accountHolder: string | null;
}

export interface ImportReviewProps {
  drafts: ReviewDraft[];
  onUpdate: (uid: string, patch: Partial<ImportDraft>) => void;
  onRemove: (uid: string) => void;
  onRemoveMany: (uids: string[]) => void;
  /** `importAnyway`: the flagged duplicates the user chose to add ("Add anyway"), sent with
   *  the drafts Confirm sends anyway (see `useImportConfirm`). */
  onConfirm: (uids?: string[], importAnyway?: string[]) => void | Promise<void>;
  isSubmitting?: boolean;
  onDiscard: () => void | Promise<void>;
  issues?: ImportIssue[];
  onMapIssue?: (eventId: string, draft: ImportDraft) => void;
  /** Told the current "Add anyway" marks (draft uids) whenever they change, so a confirm the
   *  review does not start itself (a banner retry) sends the same set. */
  onAddAnywayChange?: (uids: string[]) => void;
  /** Marks restored from a saved review snapshot; the draft must still be flagged. */
  initialAddAnyway?: string[];
  /** Open the committed transaction an enrichment draft will enrich ("View"). */
  onViewMatch?: (transactionId: string) => void;
  /** The "Import into" picker, shown in the summary box. */
  target?: ReactNode;
}

export const MAP_ACTIONS = [
  "buy",
  "sell",
  "bonus",
  "dividend",
  "coupon",
  "interest",
  "savings_plan",
  "deposit",
  "withdrawal",
] as const;

export const REVIEW_COLS: ColDef<ReviewDraft>[] = [
  { key: "confidence", get: (d) => d.confidence, type: "numeric" },
  { key: "assetClass", get: (d) => d.assetClass, type: "text" },
  { key: "action", get: (d) => d.action, type: "text" },
  { key: "name", get: (d) => d.name ?? "", type: "text" },
  { key: "isin", get: (d) => d.isin ?? d.wkn ?? "", type: "text" },
  { key: "executedAt", get: (d) => d.executedAt, type: "date" },
  { key: "quantity", get: (d) => d.quantity, type: "numeric" },
  { key: "price", get: (d) => d.price, type: "numeric" },
  { key: "total", get: (d) => d.total ?? "", type: "numeric" },
  { key: "fees", get: (d) => d.fees ?? "", type: "numeric" },
];
