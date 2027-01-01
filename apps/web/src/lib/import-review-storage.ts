import type { ImportDraft, ImportIssue, ReviewDraft } from "@/components/import-flow/types";

const KEY_PREFIX = "pocket:import-review:";

/** One review's unsaved state, kept in sessionStorage until Confirm or Discard. */
export interface ImportReviewSnapshot {
  version: 1;
  importId: string;
  drafts: ReviewDraft[];
  issues: ImportIssue[];
  portfolioId: string;
  /** Draft uids marked "Add anyway". */
  importAnyway: string[];
  /**
   * The server positions the review knew when the snapshot was taken. Includes rows the
   * user removed locally: the server still has them, so they must not look like newly
   * added drafts on the next load.
   */
  knownServerIdx: number[];
}

export function importReviewStorageKey(importId: string): string {
  return `${KEY_PREFIX}${importId}`;
}

function reviewStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReviewDraft(value: unknown, importId: string): value is ReviewDraft {
  if (!isRecord(value)) return false;
  return (
    typeof value.uid === "string" &&
    value.importId === importId &&
    typeof value._serverIdx === "number" &&
    Number.isInteger(value._serverIdx) &&
    value._serverIdx >= -1 &&
    typeof value.assetClass === "string" &&
    typeof value.action === "string" &&
    typeof value.quantity === "string" &&
    typeof value.unit === "string" &&
    typeof value.price === "string" &&
    typeof value.currency === "string" &&
    typeof value.executedAt === "string" &&
    typeof value.confidence === "number"
  );
}

function parseServerIndices(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<number>();
  const indices: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || seen.has(item)) {
      return null;
    }
    seen.add(item);
    indices.push(item);
  }
  return indices;
}

function parseSnapshot(raw: string, importId: string): ImportReviewSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== 1 || parsed.importId !== importId) return null;
  if (!Array.isArray(parsed.drafts) || !Array.isArray(parsed.issues)) return null;
  if (!Array.isArray(parsed.importAnyway) || typeof parsed.portfolioId !== "string") return null;
  const knownServerIdx = parseServerIndices(parsed.knownServerIdx);
  if (!knownServerIdx) return null;
  if (!parsed.drafts.every((draft) => isReviewDraft(draft, importId))) return null;
  if (!parsed.issues.every((issue) => isRecord(issue))) return null;
  if (!parsed.importAnyway.every((uid) => typeof uid === "string")) return null;

  const known = new Set(knownServerIdx);
  const seenServerIdx = new Set<number>();
  for (const draft of parsed.drafts) {
    if (draft._serverIdx >= 0) {
      if (!known.has(draft._serverIdx) || seenServerIdx.has(draft._serverIdx)) return null;
      seenServerIdx.add(draft._serverIdx);
    }
  }

  return {
    version: 1,
    importId,
    drafts: parsed.drafts as ReviewDraft[],
    issues: parsed.issues as ImportIssue[],
    portfolioId: parsed.portfolioId,
    importAnyway: parsed.importAnyway as string[],
    knownServerIdx,
  };
}

export function buildImportReviewSnapshot(input: {
  importId: string;
  drafts: ReviewDraft[];
  issues: ImportIssue[];
  portfolioId: string;
  importAnyway: string[];
  knownServerIdx: number[];
}): ImportReviewSnapshot {
  const draftUids = new Set(input.drafts.map((draft) => draft.uid));
  return {
    version: 1,
    importId: input.importId,
    drafts: input.drafts,
    issues: input.issues,
    portfolioId: input.portfolioId,
    importAnyway: [...new Set(input.importAnyway)].filter((uid) => draftUids.has(uid)).sort(),
    knownServerIdx: [...new Set(input.knownServerIdx)].sort((a, b) => a - b),
  };
}

/**
 * The snapshot can be restored only while it still describes this server list: no
 * snapshot draft may point at a server row that is gone (or never existed), and every
 * server row must be one the snapshot knew about (a server row it does not know means
 * the import changed). Rows the user removed stay absent because they are not in it.
 */
export function snapshotMatchesServer(
  snapshot: ImportReviewSnapshot,
  serverDrafts: ImportDraft[],
): boolean {
  const known = new Set(snapshot.knownServerIdx);
  for (let idx = 0; idx < serverDrafts.length; idx++) {
    if (!known.has(idx)) return false;
  }
  for (const draft of snapshot.drafts) {
    if (draft._serverIdx < 0) continue;
    const serverDraft = serverDrafts[draft._serverIdx];
    if (!serverDraft) return false;
    const snapshotExternalId = draft.externalId ?? null;
    const serverExternalId = (serverDraft as { externalId?: string | null }).externalId ?? null;
    if (
      (snapshotExternalId !== null || serverExternalId !== null) &&
      snapshotExternalId !== serverExternalId
    ) {
      return false;
    }
  }
  return true;
}

export function readImportReviewSnapshot(importId: string): ImportReviewSnapshot | null {
  const storage = reviewStorage();
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(importReviewStorageKey(importId));
  } catch {
    return null;
  }
  if (raw === null) return null;
  const snapshot = parseSnapshot(raw, importId);
  if (!snapshot) clearImportReviewSnapshot(importId);
  return snapshot;
}

export function writeImportReviewSnapshot(snapshot: ImportReviewSnapshot): void {
  const storage = reviewStorage();
  if (!storage) return;
  try {
    storage.setItem(importReviewStorageKey(snapshot.importId), JSON.stringify(snapshot));
  } catch {
    // Quota exceeded, private mode or disabled storage: keep reviewing without persistence.
  }
}

export function clearImportReviewSnapshot(importId: string): void {
  const storage = reviewStorage();
  if (!storage) return;
  try {
    storage.removeItem(importReviewStorageKey(importId));
  } catch {
    // Storage unavailable: nothing to clear.
  }
}

/** The part of a server draft the partial-confirm re-indexing needs: its stable id. */
export interface ImportReviewServerDraft {
  externalId?: string | null;
}

/**
 * After a partial confirm the server pruned the confirmed drafts and re-indexed the
 * rest. Point the remaining local drafts at their new server positions, and return the
 * server list as it stands after the prune (the next partial confirm can happen before
 * refreshed props arrive, so its positions must not be derived from the stale prop).
 */
export function reindexAfterPartialConfirm(
  drafts: ReviewDraft[],
  serverDrafts: ImportReviewServerDraft[],
  confirmed: ReviewDraft[],
): {
  drafts: ReviewDraft[];
  knownServerIdx: number[];
  serverDrafts: ImportReviewServerDraft[];
} {
  const confirmedUids = new Set(confirmed.map((draft) => draft.uid));
  const confirmedServerIdx = new Set<number>();
  const confirmedExternalIds = new Set<string>();
  for (const draft of confirmed) {
    if (draft._serverIdx >= 0) confirmedServerIdx.add(draft._serverIdx);
    if (draft.externalId) confirmedExternalIds.add(draft.externalId);
  }
  const remainingServerOldIdx = serverDrafts
    .map((_, idx) => idx)
    .filter((idx) => {
      if (confirmedServerIdx.has(idx)) return false;
      const externalId = serverDrafts[idx].externalId;
      return !(externalId && confirmedExternalIds.has(externalId));
    });
  const remainingServerDrafts = remainingServerOldIdx.map((idx) => serverDrafts[idx]);
  const oldToNew = new Map<number, number>();
  remainingServerOldIdx.forEach((oldIdx, newIdx) => oldToNew.set(oldIdx, newIdx));
  const reindexed = drafts
    .filter((draft) => !confirmedUids.has(draft.uid))
    .map((draft) => {
      if (draft._serverIdx < 0) return draft;
      const nextIdx = oldToNew.get(draft._serverIdx);
      return nextIdx === undefined ? draft : { ...draft, _serverIdx: nextIdx };
    });
  return {
    drafts: reindexed,
    knownServerIdx: remainingServerDrafts.map((_, idx) => idx),
    serverDrafts: remainingServerDrafts,
  };
}
