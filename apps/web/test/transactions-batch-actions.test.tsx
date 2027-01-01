import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const { refresh, apiMock, openAssistant, toast } = vi.hoisted(() => ({
  refresh: vi.fn(),
  apiMock: {
    bulkDeleteTransactions: vi.fn(),
    resolveDraftTransactions: vi.fn(),
    reassignTransactions: vi.fn(),
    getImport: vi.fn(),
  },
  openAssistant: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", () => ({ useApiClient: () => apiMock }));
vi.mock("@/components/assistant/assistant-provider", () => ({
  useAssistant: () => ({ open: openAssistant }),
}));
vi.mock("sonner", () => ({ toast }));

import { ApiError } from "@portfolio/api-client";
import {
  clearAssistantReturn,
  peekAssistantReturnImportId,
  setAssistantReturn,
} from "@/lib/assistant-return";
import { useBatchActions } from "../src/components/transactions-table/batch-actions";

type Entry = { id: string; portfolioId: string; status?: string };

const ENTRIES: Entry[] = [
  { id: "a", portfolioId: "p1", status: "draft" },
  { id: "b", portfolioId: "p1", status: "confirmed" },
  { id: "c", portfolioId: "p2", status: "draft" },
];

const THREE_DRAFTS: Entry[] = [
  { id: "a", portfolioId: "p1", status: "draft" },
  { id: "b", portfolioId: "p1", status: "draft" },
  { id: "c", portfolioId: "p1", status: "draft" },
];

function setup({
  clearSelection = vi.fn(),
  keepSelected = vi.fn(),
  entries = ENTRIES,
  draftCount,
  locale = "en",
  msgs = messages,
}: {
  clearSelection?: () => void;
  keepSelected?: (ids: Iterable<string>) => void;
  entries?: Entry[];
  draftCount?: number;
  locale?: "en" | "id";
  msgs?: typeof messages;
} = {}) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <NextIntlClientProvider locale={locale} messages={msgs}>
      {children}
    </NextIntlClientProvider>
  );
  const hook = renderHook(
    () => useBatchActions({ selectedEntries: entries, clearSelection, keepSelected, draftCount }),
    { wrapper },
  );
  return { ...hook, clearSelection, keepSelected };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAssistantReturn();
  openAssistant.mockReset();
  apiMock.getImport.mockReset();
  apiMock.bulkDeleteTransactions.mockResolvedValue(undefined);
  apiMock.resolveDraftTransactions.mockResolvedValue({ updated: 1 });
});

describe("useBatchActions", () => {
  it("batch-deletes per portfolio, clears selection, refreshes and closes the confirm", async () => {
    const { result, clearSelection } = setup();
    act(() => result.current.setConfirming(true));
    await act(() => result.current.onBatchDelete());
    expect(apiMock.bulkDeleteTransactions).toHaveBeenCalledWith("p1", ["a", "b"]);
    expect(apiMock.bulkDeleteTransactions).toHaveBeenCalledWith("p2", ["c"]);
    expect(clearSelection).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    expect(result.current.confirming).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it("batch-resolves only drafts", async () => {
    const { result } = setup();
    await act(() => result.current.onBatchResolve("confirm"));
    expect(apiMock.resolveDraftTransactions).toHaveBeenCalledWith("p1", ["a"], "confirm");
    expect(apiMock.resolveDraftTransactions).toHaveBeenCalledWith("p2", ["c"], "confirm");
    expect(apiMock.resolveDraftTransactions).toHaveBeenCalledTimes(2);
  });

  it("toasts the confirmed count and the drafts left from the server draft count", async () => {
    apiMock.resolveDraftTransactions.mockResolvedValueOnce({ updated: 3 });
    const { result } = setup({ entries: THREE_DRAFTS, draftCount: 5 });
    await act(() => result.current.onBatchResolve("confirm"));
    expect(toast.success).toHaveBeenCalledWith("3 confirmed · 2 drafts left");
  });

  it("toasts the Indonesian result and discard wording", async () => {
    apiMock.resolveDraftTransactions.mockResolvedValueOnce({ updated: 3 });
    const idHook = setup({
      entries: THREE_DRAFTS,
      draftCount: 5,
      locale: "id",
      msgs: idMessages as unknown as typeof messages,
    });
    await act(() => idHook.result.current.onBatchResolve("confirm"));
    expect(toast.success).toHaveBeenCalledWith("3 dikonfirmasi · 2 draf tersisa");

    toast.success.mockClear();
    apiMock.resolveDraftTransactions.mockResolvedValueOnce({ updated: 3 });
    const discardHook = setup({ entries: THREE_DRAFTS, draftCount: 5 });
    await act(() => discardHook.result.current.onBatchResolve("discard"));
    expect(toast.success).toHaveBeenCalledWith("3 discarded · 2 drafts left");

    toast.success.mockClear();
    apiMock.resolveDraftTransactions.mockResolvedValueOnce({ updated: 3 });
    const idDiscardHook = setup({
      entries: THREE_DRAFTS,
      draftCount: 5,
      locale: "id",
      msgs: idMessages as unknown as typeof messages,
    });
    await act(() => idDiscardHook.result.current.onBatchResolve("discard"));
    expect(toast.success).toHaveBeenCalledWith("3 dibuang · 2 draf tersisa");
  });

  it("shows only the confirmed count when no drafts remain", async () => {
    apiMock.resolveDraftTransactions.mockResolvedValueOnce({ updated: 3 });
    const { result } = setup({ entries: THREE_DRAFTS, draftCount: 3 });
    await act(() => result.current.onBatchResolve("confirm"));
    expect(toast.success).toHaveBeenCalledWith("3 confirmed");
  });

  it("toasts and swallows a transfer-cost-basis refusal on a single resolve", async () => {
    apiMock.resolveDraftTransactions.mockRejectedValueOnce(
      new ApiError(400, JSON.stringify({ error: "transfer_cost_basis_required" })),
    );
    const { result } = setup();
    const closeDetail = vi.fn();
    await act(() =>
      result.current.onResolveOne({ id: "a", portfolioId: "p1" } as never, "confirm", closeDetail),
    );
    expect(toast.error).toHaveBeenCalled();
    expect(closeDetail).not.toHaveBeenCalled();
    expect(result.current.resolvingId).toBeNull();
  });

  it("toasts and resolves when a single resolve rejects with a 503", async () => {
    apiMock.resolveDraftTransactions.mockRejectedValueOnce(new ApiError(503, ""));
    const { result } = setup();
    const closeDetail = vi.fn();
    await act(async () => {
      await result.current.onResolveOne(
        { id: "a", portfolioId: "p1" } as never,
        "confirm",
        closeDetail,
      );
    });
    expect(toast.error).toHaveBeenCalledWith("Couldn't update this draft. Please try again.");
    expect(closeDetail).not.toHaveBeenCalled();
    expect(result.current.resolvingId).toBeNull();
  });

  it("closes the detail before reopening the assistant when the marked import has no drafts left", async () => {
    const order: string[] = [];
    apiMock.getImport.mockImplementation(async () => {
      order.push("getImport");
      return { hasDraft: false };
    });
    openAssistant.mockImplementation(() => {
      order.push("open");
    });
    setAssistantReturn("impX", "/en/transactions");
    const closeDetail = vi.fn(() => {
      order.push("closeDetail");
    });
    const { result } = setup();

    await act(async () => {
      await result.current.onResolveOne(
        { id: "a", portfolioId: "p1", importId: "impX" } as never,
        "confirm",
        closeDetail,
      );
    });

    expect(apiMock.getImport).toHaveBeenCalledWith("impX");
    expect(closeDetail).toHaveBeenCalledTimes(1);
    expect(openAssistant).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["getImport", "closeDetail", "open"]);
    expect(peekAssistantReturnImportId()).toBeNull();
  });

  it("keeps the detail open when the marked import still has a draft", async () => {
    apiMock.getImport.mockResolvedValue({ hasDraft: true });
    setAssistantReturn("impX", "/en/transactions");
    const closeDetail = vi.fn();
    const { result } = setup();

    await act(async () => {
      await result.current.onResolveOne(
        { id: "a", portfolioId: "p1", importId: "impX" } as never,
        "confirm",
        closeDetail,
      );
    });

    expect(apiMock.getImport).toHaveBeenCalledWith("impX");
    expect(closeDetail).not.toHaveBeenCalled();
    expect(openAssistant).not.toHaveBeenCalled();
    expect(peekAssistantReturnImportId()).toBe("impX");
  });

  it("reports a failed batch delete on one portfolio, refreshes and keeps only that portfolio selected", async () => {
    apiMock.bulkDeleteTransactions.mockImplementation(async (portfolioId: string) => {
      if (portfolioId === "p2") throw new ApiError(429, '{"error":"rate_limited"}', "7");
      return { deleted: 2 };
    });
    const { result, clearSelection, keepSelected } = setup();
    act(() => result.current.setConfirming(true));
    await act(async () => {
      await result.current.onBatchDelete();
    });
    expect(toast.error).toHaveBeenCalledWith("Too many requests. Try again in 7 seconds.");
    expect(refresh).toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
    expect(keepSelected).toHaveBeenCalledWith(["c"]);
    expect(result.current.confirming).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it("keeps only the uncompleted ids of a portfolio whose later chunk failed", async () => {
    const entries = Array.from({ length: 1200 }, (_, i) => ({
      id: `id${i}`,
      portfolioId: "p1",
      status: "confirmed",
    }));
    apiMock.bulkDeleteTransactions.mockImplementation(
      async (_portfolioId: string, ids: string[]) => {
        if (ids.includes("id500")) throw new ApiError(429, '{"error":"rate_limited"}');
        return { deleted: ids.length };
      },
    );
    const { result, keepSelected } = setup({ entries });
    act(() => result.current.setConfirming(true));
    await act(async () => {
      await result.current.onBatchDelete();
    });
    expect(keepSelected).toHaveBeenCalledWith(
      Array.from({ length: 700 }, (_, i) => `id${500 + i}`),
    );
  });

  it("keeps the transfer-cost-basis toast on a failed batch resolve", async () => {
    apiMock.resolveDraftTransactions.mockImplementation(async (portfolioId: string) => {
      if (portfolioId === "p2") {
        throw new ApiError(400, JSON.stringify({ error: "transfer_cost_basis_required" }));
      }
      return { updated: 1 };
    });
    const { result, keepSelected } = setup();
    await act(async () => {
      await result.current.onBatchResolve("confirm");
    });
    expect(toast.error).toHaveBeenCalledWith(messages.Transactions.draftTransferCostBasisRequired);
    expect(keepSelected).toHaveBeenCalledWith(["c"]);
  });

  it("reports a failed batch resolve on one portfolio, refreshes and keeps only that portfolio selected", async () => {
    apiMock.resolveDraftTransactions.mockImplementation(async (portfolioId: string) => {
      if (portfolioId === "p2") throw new ApiError(429, '{"error":"rate_limited"}');
      return { updated: 1 };
    });
    const { result, clearSelection, keepSelected } = setup();
    await act(async () => {
      await result.current.onBatchResolve("confirm");
    });
    expect(toast.error).toHaveBeenCalledWith("Too many requests. Wait a moment, then try again.");
    expect(refresh).toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
    expect(keepSelected).toHaveBeenCalledWith(["c"]);
    expect(result.current.busy).toBe(false);
  });

  it("reassigns, summarises the result and clears the dialog", async () => {
    apiMock.reassignTransactions.mockResolvedValue({
      moved: 1,
      skippedConflicts: 0,
      skippedLoans: 0,
      skippedMergers: 0,
    });
    const { result, clearSelection } = setup();
    act(() => result.current.setReassignRows(ENTRIES));
    await act(() => result.current.doReassign("p2"));
    // Rows already in the target portfolio are not sent.
    expect(apiMock.reassignTransactions).toHaveBeenCalledTimes(1);
    expect(apiMock.reassignTransactions).toHaveBeenCalledWith("p1", ["a", "b"], "p2");
    expect(toast.success).toHaveBeenCalled();
    expect(result.current.reassignRows).toBeNull();
    expect(clearSelection).toHaveBeenCalled();
  });

  it("counts a skipped merger leg in the reassign summary", async () => {
    apiMock.reassignTransactions.mockResolvedValue({
      moved: 2,
      skippedConflicts: 0,
      skippedLoans: 0,
      skippedMergers: 1,
    });
    const { result } = setup();
    act(() => result.current.setReassignRows(ENTRIES));
    await act(() => result.current.doReassign("p2"));
    expect(toast.success).toHaveBeenCalledWith("Moved 2; skipped 1.");
  });

  it("reports a failed reassign on one portfolio, still summarises the other, refreshes and keeps the failed portfolio selected", async () => {
    apiMock.reassignTransactions.mockImplementation(async (portfolioId: string) => {
      if (portfolioId === "p2") throw new ApiError(429, '{"error":"rate_limited"}', "5");
      return { moved: 2, skippedConflicts: 1, skippedLoans: 0, skippedMergers: 0 };
    });
    const { result, clearSelection, keepSelected } = setup();
    act(() => result.current.setReassignRows(ENTRIES));
    await act(async () => {
      await result.current.doReassign("p3");
    });
    expect(apiMock.reassignTransactions).toHaveBeenCalledWith("p1", ["a", "b"], "p3");
    expect(apiMock.reassignTransactions).toHaveBeenCalledWith("p2", ["c"], "p3");
    expect(toast.success).toHaveBeenCalledWith("Moved 2; skipped 1.");
    expect(toast.error).toHaveBeenCalledWith("Too many requests. Try again in 5 seconds.");
    expect(refresh).toHaveBeenCalled();
    expect(result.current.reassignRows).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(keepSelected).toHaveBeenCalledWith(["c"]);
  });

  it("counts skipped merger legs in the reassign toast", async () => {
    apiMock.reassignTransactions.mockResolvedValue({
      moved: 1,
      skippedConflicts: 0,
      skippedLoans: 0,
      skippedMergers: 1,
    });
    const { result } = setup();
    act(() => result.current.setReassignRows(ENTRIES));
    await act(async () => {
      await result.current.doReassign("p2");
    });
    expect(toast.success).toHaveBeenCalledWith("Moved 1; skipped 1.");
  });

  it("reports a skipped merger leg instead of claiming nothing moved for the target", async () => {
    apiMock.reassignTransactions.mockResolvedValue({
      moved: 0,
      skippedConflicts: 0,
      skippedLoans: 0,
      skippedMergers: 1,
    });
    const { result } = setup();
    act(() => result.current.setReassignRows(ENTRIES));
    await act(async () => {
      await result.current.doReassign("p2");
    });
    expect(toast.success).toHaveBeenCalledWith("Moved 0; skipped 1.");
    expect(toast.info).not.toHaveBeenCalled();
  });
});
