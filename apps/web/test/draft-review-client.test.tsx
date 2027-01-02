import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { onImportChanged } from "@/lib/import-events";
import {
  clearAssistantReturn,
  consumeAssistantReopen,
  consumeAssistantReturn,
  setAssistantReturn,
} from "@/lib/assistant-return";
import type { ImportDraft } from "../src/components/import-flow/types";

const push = vi.fn();
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => search.params }));
const refresh = vi.fn();
const openAssistant = vi.fn();
const confirmImport = vi.fn(async () => ({ confirmed: 1, transactions: [] }));
const discardImport = vi.fn(async () => undefined);
const enrichImport = vi.fn(async () => ({ enriched: 1, skipped: [] }));
const listTransactionsByIds = vi.fn(async (_pf: string, ids: string[]) =>
  ids.map((id) => ({ id, type: "buy", currency: "EUR", quantity: "3", price: "180" })),
);
const checkImportDuplicates = vi.fn(async () => ({ annotations: [] }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    confirmImport,
    discardImport,
    enrichImport,
    listTransactionsByIds,
    checkImportDuplicates,
  }),
}));

vi.mock("@/components/assistant/assistant-provider", () => ({
  useAssistant: () => ({
    available: true,
    status: null,
    isOpen: false,
    open: openAssistant,
    close: vi.fn(),
  }),
}));

// The detail sheet has its own tests; here it only has to receive the fetched row.
vi.mock("@/components/transaction-detail-sheet", () => ({
  TransactionDetailSheet: ({
    tx,
    open,
    onEdit,
  }: {
    tx: { id: string } | null;
    open: boolean;
    onEdit?: (tx: { id: string }) => void;
  }) =>
    open && tx ? (
      <div role="dialog" aria-label={`tx ${tx.id}`}>
        {onEdit && <button onClick={() => onEdit(tx)}>Edit transaction</button>}
      </div>
    ) : null,
}));

import { DraftReviewClient } from "../src/components/draft-review-client";

const DRAFT: ImportDraft = {
  assetClass: "equity",
  action: "buy",
  name: "Apple Inc",
  quantity: "3",
  unit: "shares",
  price: "180",
  fees: "0",
  currency: "EUR",
  executedAt: "2026-03-01",
  confidence: 1,
};

function renderClient() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DraftReviewClient importId="imp1" initialPortfolioId={null} drafts={[DRAFT]} />
    </NextIntlClientProvider>,
  );
}

function renderDrafts(drafts: ImportDraft[], importId = "imp1") {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DraftReviewClient importId={importId} initialPortfolioId={null} drafts={drafts} />
    </NextIntlClientProvider>,
  );
}

function editDraftPrice(name: string, price: string) {
  fireEvent.click(
    within(screen.getByRole("table")).getByRole("button", {
      name: `${messages.Import.review.edit.open}: ${name}`,
    }),
  );
  fireEvent.change(screen.getByLabelText(messages.Import.fields.price), {
    target: { value: price },
  });
  fireEvent.click(screen.getByRole("button", { name: messages.Import.review.edit.done }));
}

describe("DraftReviewClient", () => {
  beforeEach(() => {
    search.params = new URLSearchParams();
    push.mockClear();
    refresh.mockClear();
    openAssistant.mockClear();
    clearAssistantReturn();
    confirmImport.mockClear();
    discardImport.mockClear();
    enrichImport.mockClear();
    checkImportDuplicates.mockClear();
    sessionStorage.clear();
  });

  afterEach(async () => {
    cleanup();
    await new Promise((r) => setTimeout(r, 0));
  });

  it("renders the staged drafts", () => {
    renderClient();
    expect(screen.getAllByText("Apple Inc").length).toBeGreaterThan(0);
  });

  it("confirms the (uid-stripped) drafts and returns to the import page", async () => {
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      // The per-row duplicate resolutions travel with every confirm (empty when there are none).
      expect(confirmImport).toHaveBeenCalledWith("imp1", [DRAFT], [], undefined, false, false, []),
    );
    expect(push).toHaveBeenCalledWith("/transactions");
  });

  it("drops a trailing decimal point from an edited draft price before confirming", async () => {
    renderClient();
    editDraftPrice("Apple Inc", "45.");
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      expect(confirmImport).toHaveBeenCalledWith(
        "imp1",
        [{ ...DRAFT, price: "45" }],
        [],
        undefined,
        false,
        false,
        [],
      ),
    );
  });

  it("excludes likely-duplicate drafts from the default Confirm (#196)", async () => {
    // A clean draft plus a flagged one. Default Confirm should only submit the clean one.
    const flaggedDraft: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient
          importId="imp1"
          initialPortfolioId={null}
          drafts={[DRAFT, flaggedDraft]}
        />
      </NextIntlClientProvider>,
    );

    // Click the global Confirm button (no rows selected).
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      // Only the clean DRAFT reaches the API; the likelyDuplicate is excluded.
      // The per-row duplicate resolutions travel with every confirm (empty when there are none).
      expect(confirmImport).toHaveBeenCalledWith("imp1", [DRAFT], [], undefined, false, false, []),
    );
  });

  it("surfaces a cross-source duplicate 409 and re-confirms with acknowledgement (#217)", async () => {
    confirmImport
      .mockRejectedValueOnce(
        new ApiError(
          409,
          JSON.stringify({ error: "duplicate_transactions", count: 1, duplicates: [] }),
        ),
      )
      .mockResolvedValueOnce({ confirmed: 1, transactions: [] });
    renderClient();

    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );

    // The duplicate banner renders instead of the generic review error.
    const importAnyway = await screen.findByRole("button", {
      name: messages.Duplicates.importAnyway,
    });
    fireEvent.click(importAnyway);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/transactions"));
    // First attempt did not acknowledge; the retry does.
    expect(confirmImport).toHaveBeenNthCalledWith(
      1,
      "imp1",
      [DRAFT],
      [],
      undefined,
      false,
      false,
      [],
    );
    expect(confirmImport).toHaveBeenNthCalledWith(
      2,
      "imp1",
      [DRAFT],
      [],
      undefined,
      false,
      true,
      [],
    );
  });

  it("discards the import and returns to the import page", async () => {
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.discard,
      }),
    );
    await waitFor(() => expect(discardImport).toHaveBeenCalledWith("imp1"));
    expect(push).toHaveBeenCalledWith("/transactions");
  });

  it("Enrich existing calls enrichImport with the draft payload and drops the draft (#230)", async () => {
    const MATCHED_TX_ID = "tx-existing-001";
    confirmImport.mockRejectedValueOnce(
      new ApiError(
        409,
        JSON.stringify({
          error: "duplicate_transactions",
          count: 1,
          duplicates: [
            {
              name: "Apple Inc",
              action: "buy",
              quantity: "3",
              executedAt: "2026-03-01",
              matchedSource: "csv",
              matchedExecutedAt: "2026-03-01",
              draftIndex: 0,
              matchedTransactionId: MATCHED_TX_ID,
            },
          ],
        }),
      ),
    );
    renderClient();

    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );

    // Duplicate banner lists the match with "Enrich existing" button.
    const enrichBtn = await screen.findByRole("button", {
      name: messages.Duplicates.enrichExisting,
    });
    fireEvent.click(enrichBtn);

    await waitFor(() =>
      expect(enrichImport).toHaveBeenCalledWith(
        "imp1",
        [expect.objectContaining({ targetTransactionId: MATCHED_TX_ID })],
        undefined,
      ),
    );
    // The enriched draft is the only one; no re-confirm, but the draft is removed.
    expect(confirmImport).toHaveBeenCalledTimes(1); // only the original (failed) call
    // After enriching the sole draft the duplicate banner is cleared.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: messages.Duplicates.enrichExisting })).toBeNull(),
    );
  });

  it("sends a duplicate marked Add anyway with an explicit import resolution (#1362)", async () => {
    const flagged: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId={null} drafts={[DRAFT, flagged]} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      within(screen.getByRole("table")).getByRole("button", {
        name: new RegExp(`^${messages.Import.review.addAnyway}:`),
      }),
    );
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      expect(confirmImport).toHaveBeenCalledWith(
        "imp1",
        [DRAFT, flagged],
        [],
        undefined,
        false,
        false,
        [{ draftIndex: 1, action: "import" }],
      ),
    );
  });

  it("View opens the matched transaction from the import's portfolio (#1362)", async () => {
    const enrich: ImportDraft = {
      ...DRAFT,
      likelyDuplicate: {
        kind: "enrichment",
        source: "pdf",
        executedAt: "2026-03-01",
        matchedTransactionId: "tx-9",
      },
    };
    // The target portfolio's re-check returns the same enrichment.
    checkImportDuplicates.mockResolvedValueOnce({
      annotations: [
        {
          draftIndex: 0,
          kind: "enrichment",
          matchedTransactionId: "tx-9",
          matchedSource: "pdf",
          matchedExecutedAt: "2026-03-01",
        },
      ],
    } as never);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId="pf-1" drafts={[enrich]} />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(checkImportDuplicates).toHaveBeenCalled());
    fireEvent.click(
      await within(screen.getByRole("table")).findByRole("button", {
        name: new RegExp(`^${messages.Import.review.viewMatch}:`),
      }),
    );
    await waitFor(() => expect(listTransactionsByIds).toHaveBeenCalledWith("pf-1", ["tx-9"]));
    expect(await screen.findByRole("dialog", { name: "tx tx-9" })).toBeInTheDocument();
  });

  it("Edit from the matched transaction keeps the URL scope", async () => {
    search.params = new URLSearchParams("scope=h%3AX");
    const enrich: ImportDraft = {
      ...DRAFT,
      likelyDuplicate: {
        kind: "enrichment",
        source: "pdf",
        executedAt: "2026-03-01",
        matchedTransactionId: "tx-9",
      },
    };
    checkImportDuplicates.mockResolvedValueOnce({
      annotations: [
        {
          draftIndex: 0,
          kind: "enrichment",
          matchedTransactionId: "tx-9",
          matchedSource: "pdf",
          matchedExecutedAt: "2026-03-01",
        },
      ],
    } as never);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <DraftReviewClient importId="imp1" initialPortfolioId="pf-1" drafts={[enrich]} />
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(checkImportDuplicates).toHaveBeenCalled());
      fireEvent.click(
        await within(screen.getByRole("table")).findByRole("button", {
          name: new RegExp(`^${messages.Import.review.viewMatch}:`),
        }),
      );
      fireEvent.click(await screen.findByRole("button", { name: "Edit transaction" }));
      expect(open).toHaveBeenCalledWith(
        "/en/transactions/tx-9/edit?scope=h%3AX",
        "_blank",
        "noopener",
      );
    } finally {
      open.mockRestore();
    }
  });

  it("carries sameRecord from the annotations onto the draft (#1388)", async () => {
    checkImportDuplicates.mockResolvedValueOnce({
      annotations: [
        {
          draftIndex: 0,
          kind: "duplicate",
          sameRecord: true,
          matchedTransactionId: "tx-9",
          matchedSource: "csv",
          matchedExecutedAt: "2026-03-01",
        },
      ],
    } as never);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId="pf-1" drafts={[DRAFT]} />
      </NextIntlClientProvider>,
    );
    expect(
      await within(screen.getByRole("table")).findByText(/^The very same record/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: new RegExp(`^${messages.Import.review.addAnyway}:`),
      }),
    ).toBeNull();
  });

  it("keeps a marked duplicate through the account-mismatch retry (#1362)", async () => {
    const flagged: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    confirmImport.mockRejectedValueOnce(
      new ApiError(
        409,
        JSON.stringify({ error: "account_mismatch", kind: "no_match", detected: "X1" }),
      ),
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId={null} drafts={[DRAFT, flagged]} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      within(screen.getByRole("table")).getByRole("button", {
        name: new RegExp(`^${messages.Import.review.addAnyway}:`),
      }),
    );
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    // The failed Confirm keeps the mark on screen …
    expect(
      await within(screen.getByRole("table")).findByRole("button", {
        name: new RegExp(`^${messages.Import.review.undoAddAnyway}:`),
      }),
    ).toBeInTheDocument();
    // … and the retry still sends it as its own transaction.
    fireEvent.click(
      await screen.findByRole("button", { name: messages.Import.accountMismatch.importAnyway }),
    );
    await waitFor(() => expect(confirmImport).toHaveBeenCalledTimes(2));
    expect(confirmImport).toHaveBeenLastCalledWith(
      "imp1",
      [DRAFT, flagged],
      [],
      undefined,
      true,
      false,
      [{ draftIndex: 1, action: "import" }],
    );
  });

  it("tells the user when View finds no transaction (#1362)", async () => {
    listTransactionsByIds.mockResolvedValueOnce([]);
    checkImportDuplicates.mockResolvedValueOnce({
      annotations: [
        {
          draftIndex: 0,
          kind: "enrichment",
          matchedTransactionId: "gone",
          matchedSource: "pdf",
          matchedExecutedAt: "2026-03-01",
        },
      ],
    } as never);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId="pf-1" drafts={[DRAFT]} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      await within(screen.getByRole("table")).findByRole("button", {
        name: new RegExp(`^${messages.Import.review.viewMatch}:`),
      }),
    );
    expect(await screen.findByText(messages.Import.review.viewMatchFailed)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers no View until the flags describe the selected portfolio (#1362)", async () => {
    let answer: (v: unknown) => void = () => {};
    checkImportDuplicates.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)) as never,
    );
    const enrich: ImportDraft = {
      ...DRAFT,
      likelyDuplicate: {
        kind: "enrichment",
        source: "pdf",
        executedAt: "2026-03-01",
        matchedTransactionId: "tx-9",
      },
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient
          importId="imp1"
          initialPortfolioId={null}
          drafts={[enrich]}
          portfolios={[{ id: "pf-1", name: "One", brokerage: null, accountHolder: null }]}
        />
      </NextIntlClientProvider>,
    );
    // The upload's flags were computed for no known portfolio: no View yet.
    expect(screen.queryByRole("button", { name: messages.Import.review.viewMatch })).toBeNull();
    answer({
      annotations: [
        {
          draftIndex: 0,
          kind: "enrichment",
          matchedTransactionId: "tx-9",
          matchedSource: "pdf",
          matchedExecutedAt: "2026-03-01",
        },
      ],
    });
    expect(
      await within(screen.getByRole("table")).findByRole("button", {
        name: new RegExp(`^${messages.Import.review.viewMatch}:`),
      }),
    ).toBeInTheDocument();
  });

  it("an Undo after a failed Confirm reaches the banner retry (#1362)", async () => {
    const flagged: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    confirmImport.mockRejectedValueOnce(
      new ApiError(
        409,
        JSON.stringify({ error: "account_mismatch", kind: "no_match", detected: "X1" }),
      ),
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId={null} drafts={[DRAFT, flagged]} />
      </NextIntlClientProvider>,
    );
    const table = () => within(screen.getByRole("table"));
    fireEvent.click(
      table().getByRole("button", { name: `${messages.Import.review.addAnyway}: Flagged Stock` }),
    );
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    const retry = await screen.findByRole("button", {
      name: messages.Import.accountMismatch.importAnyway,
    });
    // Undo, then retry from the banner: the duplicate is no longer sent.
    fireEvent.click(
      table().getByRole("button", {
        name: `${messages.Import.review.undoAddAnyway}: Flagged Stock`,
      }),
    );
    fireEvent.click(retry);
    await waitFor(() => expect(confirmImport).toHaveBeenCalledTimes(2));
    expect(confirmImport).toHaveBeenLastCalledWith("imp1", [DRAFT], [], undefined, true, false, []);
  });

  it("an Undo after a duplicate conflict dismisses it, so nothing stale is replayed (#1362)", async () => {
    const flagged: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    confirmImport.mockRejectedValueOnce(
      new ApiError(
        409,
        JSON.stringify({
          error: "duplicate_transactions",
          count: 1,
          duplicates: [
            {
              name: "Flagged Stock",
              action: "buy",
              quantity: "3",
              executedAt: "2026-03-01",
              matchedSource: "csv",
              matchedExecutedAt: "2026-03-01",
              draftIndex: 1,
              matchedTransactionId: "tx-1",
            },
          ],
        }),
      ),
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId={null} drafts={[DRAFT, flagged]} />
      </NextIntlClientProvider>,
    );
    const table = () => within(screen.getByRole("table"));
    fireEvent.click(
      table().getByRole("button", { name: `${messages.Import.review.addAnyway}: Flagged Stock` }),
    );
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    expect(
      await screen.findByRole("button", { name: messages.Duplicates.enrichExisting }),
    ).toBeInTheDocument();
    fireEvent.click(
      table().getByRole("button", {
        name: `${messages.Import.review.undoAddAnyway}: Flagged Stock`,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: messages.Duplicates.enrichExisting })).toBeNull(),
    );
    // Confirm again: only the clean draft goes out.
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() => expect(confirmImport).toHaveBeenCalledTimes(2));
    expect(confirmImport).toHaveBeenLastCalledWith(
      "imp1",
      [DRAFT],
      [],
      undefined,
      false,
      false,
      [],
    );
  });

  it("announces import changes on confirm and discard, and stays quiet if discard fails", async () => {
    const changed = vi.fn();
    const unsub = onImportChanged(changed);
    try {
      renderClient();
      fireEvent.click(
        within(screen.getByTestId("import-review-end")).getByRole("button", {
          name: messages.Import.confirm,
        }),
      );
      await waitFor(() => expect(changed).toHaveBeenCalledWith("imp1"));

      changed.mockClear();
      discardImport.mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(
        within(screen.getByTestId("import-review-end")).getByRole("button", {
          name: messages.Import.discard,
        }),
      );
      await waitFor(() => expect(discardImport).toHaveBeenCalledWith("imp1"));
      expect(changed).not.toHaveBeenCalled();

      fireEvent.click(
        within(screen.getByTestId("import-review-end")).getByRole("button", {
          name: messages.Import.discard,
        }),
      );
      await waitFor(() => expect(changed).toHaveBeenCalledWith("imp1"));
    } finally {
      unsub();
    }
  });

  it("returns to the assistant path and schedules reopen on full confirm when marker is set", async () => {
    setAssistantReturn("imp1", "/en/holdings");
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/holdings"));
    expect(refresh).toHaveBeenCalled();
    // Reopening waits for AssistantProvider to see the destination pathname commit.
    expect(openAssistant).not.toHaveBeenCalled();
    expect(consumeAssistantReopen("/transactions/import/imp1")).toBe(false);
    expect(consumeAssistantReopen("/holdings")).toBe(true);
    expect(consumeAssistantReturn("imp1")).toBeNull();
  });

  it("goes to /transactions and does not open the assistant when no marker is set", async () => {
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/transactions"));
    expect(openAssistant).not.toHaveBeenCalled();
    expect(consumeAssistantReopen("/transactions")).toBe(false);
  });

  it("keeps the URL scope on the way back to /transactions", async () => {
    search.params = new URLSearchParams("scope=h%3AX");
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/transactions?scope=h%3AX"));
  });

  it("uses the assistant return path unchanged under a URL scope", async () => {
    search.params = new URLSearchParams("scope=h%3AX");
    setAssistantReturn("imp1", "/en/holdings");
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.discard,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/holdings"));
  });

  it("returns to the assistant path and schedules reopen on discard when marker is set", async () => {
    setAssistantReturn("imp1", "/en/holdings?scope=all");
    renderClient();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.discard,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/holdings?scope=all"));
    expect(refresh).toHaveBeenCalled();
    expect(openAssistant).not.toHaveBeenCalled();
    expect(consumeAssistantReopen("/holdings")).toBe(true);
    expect(consumeAssistantReturn("imp1")).toBeNull();
  });

  it("keeps the marker and stays on the review page after a partial confirm", async () => {
    setAssistantReturn("imp1", "/en/holdings");
    const secondDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient
          importId="imp1"
          initialPortfolioId={null}
          drafts={[DRAFT, secondDraft]}
        />
      </NextIntlClientProvider>,
    );
    const table = within(screen.getByRole("table"));
    const checkboxes = table.getAllByRole("checkbox");
    // Select only the first row (index 1, after the select-all header checkbox).
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm selected" })[0]);
    await waitFor(() => expect(confirmImport).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
    expect(openAssistant).not.toHaveBeenCalled();
    expect(consumeAssistantReturn("imp1")).toBe("/holdings");
  });

  it("reopens the assistant on unmount when the review was left unfinished", async () => {
    setAssistantReturn("imp1", "/en/holdings");
    const { unmount } = renderClient();
    unmount();
    await waitFor(() => expect(openAssistant).toHaveBeenCalledWith());
    expect(consumeAssistantReturn("imp1")).toBeNull();
  });

  it("keeps a draft's edit and a removed row across unmount and remount", () => {
    const secondDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    const first = renderDrafts([DRAFT, secondDraft]);
    editDraftPrice("Apple Inc", "200");
    fireEvent.click(
      within(screen.getByRole("table")).getByRole("button", {
        name: `${messages.Import.remove}: Microsoft Corp`,
      }),
    );
    expect(screen.queryByText("Microsoft Corp")).toBeNull();
    expect(sessionStorage.getItem("pocket:import-review:imp1")).not.toBeNull();
    first.unmount();

    renderDrafts([DRAFT, secondDraft]);
    expect(screen.queryByText("Microsoft Corp")).toBeNull();
    expect(within(screen.getByRole("table")).getByText("200.00")).toBeInTheDocument();
    expect(screen.queryByText("180.00")).toBeNull();
  });

  it("discards a snapshot whose drafts do not match the server's list", () => {
    const secondDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    const thirdDraft: ImportDraft = { ...DRAFT, name: "Alphabet Inc" };
    const first = renderDrafts([DRAFT, secondDraft]);
    editDraftPrice("Apple Inc", "200");
    expect(sessionStorage.getItem("pocket:import-review:imp1")).not.toBeNull();
    first.unmount();

    // The server now also has a draft the snapshot never knew: the import changed.
    renderDrafts([DRAFT, secondDraft, thirdDraft]);
    expect(screen.getAllByText("Alphabet Inc").length).toBeGreaterThan(0);
    expect(within(screen.getByRole("table")).getAllByText("180.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("200.00")).toBeNull();
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("never restores a draft the server no longer has", () => {
    const secondDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    const first = renderDrafts([DRAFT, secondDraft]);
    editDraftPrice("Microsoft Corp", "250");
    first.unmount();

    renderDrafts([DRAFT]);
    expect(screen.getAllByText("Apple Inc").length).toBeGreaterThan(0);
    expect(screen.queryByText("Microsoft Corp")).toBeNull();
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("removes the snapshot after a full confirm", async () => {
    renderClient();
    editDraftPrice("Apple Inc", "200");
    expect(sessionStorage.getItem("pocket:import-review:imp1")).not.toBeNull();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/transactions"));
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("removes the snapshot after a discard", async () => {
    renderClient();
    editDraftPrice("Apple Inc", "200");
    expect(sessionStorage.getItem("pocket:import-review:imp1")).not.toBeNull();
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.discard,
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/transactions"));
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("saves the remaining drafts at the new server positions after a partial confirm", async () => {
    const secondDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    const first = renderDrafts([DRAFT, secondDraft]);
    editDraftPrice("Microsoft Corp", "250");
    const checkboxes = within(screen.getByRole("table")).getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm selected" })[0]);
    await waitFor(() => expect(confirmImport).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("Apple Inc")).toBeNull());
    expect(push).not.toHaveBeenCalled();
    const saved = JSON.parse(sessionStorage.getItem("pocket:import-review:imp1") ?? "{}");
    expect(saved.knownServerIdx).toEqual([0]);
    expect(saved.drafts).toEqual([
      expect.objectContaining({ name: "Microsoft Corp", price: "250", _serverIdx: 0 }),
    ]);
    first.unmount();

    // The server now serves only Microsoft Corp, at index 0.
    renderDrafts([secondDraft]);
    expect(within(screen.getByRole("table")).getByText("250.00")).toBeInTheDocument();
    expect(screen.queryByText("Apple Inc")).toBeNull();
  });

  it("restores Add anyway marks across a remount", () => {
    const flagged: ImportDraft = {
      ...DRAFT,
      name: "Flagged Stock",
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-03-01" },
    };
    const first = renderDrafts([DRAFT, flagged]);
    fireEvent.click(
      within(screen.getByRole("table")).getByRole("button", {
        name: new RegExp(`^${messages.Import.review.addAnyway}:`),
      }),
    );
    expect(sessionStorage.getItem("pocket:import-review:imp1")).not.toBeNull();
    first.unmount();

    renderDrafts([DRAFT, flagged]);
    expect(
      within(screen.getByRole("table")).getByRole("button", {
        name: new RegExp(`^${messages.Import.review.undoAddAnyway}:`),
      }),
    ).toBeInTheDocument();
  });

  it("does not read another import's snapshot", () => {
    const otherDraft: ImportDraft = { ...DRAFT, name: "Microsoft Corp" };
    const first = renderDrafts([otherDraft], "imp2");
    editDraftPrice("Microsoft Corp", "250");
    first.unmount();

    renderClient();
    expect(screen.queryByText("Microsoft Corp")).toBeNull();
    expect(within(screen.getByRole("table")).getByText("180.00")).toBeInTheDocument();
  });

  it("ignores a malformed snapshot and keeps the server drafts", () => {
    sessionStorage.setItem("pocket:import-review:imp1", "{not json");
    renderClient();
    expect(screen.getAllByText("Apple Inc").length).toBeGreaterThan(0);
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("re-indexes against the live server list across two partial confirms", async () => {
    const ara: ImportDraft = { ...DRAFT, name: "Ara Corp", externalId: "ext-ara" };
    const bravo: ImportDraft = { ...DRAFT, name: "Bravo Corp", externalId: "ext-bravo" };
    const charlie: ImportDraft = { ...DRAFT, name: "Charlie Corp", externalId: "ext-charlie" };
    const delta: ImportDraft = { ...DRAFT, name: "Delta Corp", externalId: "ext-delta" };
    const first = renderDrafts([ara, bravo, charlie, delta]);
    editDraftPrice("Delta Corp", "400");
    fireEvent.click(
      within(screen.getByRole("table")).getByRole("button", {
        name: `${messages.Import.remove}: Ara Corp`,
      }),
    );

    // Confirm Bravo; props still hold the original four server drafts (refresh hasn't landed).
    fireEvent.click(within(screen.getByRole("table")).getAllByRole("checkbox")[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm selected" })[0]);
    await waitFor(() => expect(screen.queryByText("Bravo Corp")).toBeNull());
    expect(screen.getAllByText("Charlie Corp").length).toBeGreaterThan(0);

    // Confirm Charlie before the refreshed server props arrive.
    fireEvent.click(within(screen.getByRole("table")).getAllByRole("checkbox")[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm selected" })[0]);
    await waitFor(() => expect(screen.queryByText("Charlie Corp")).toBeNull());

    const saved = JSON.parse(sessionStorage.getItem("pocket:import-review:imp1") ?? "{}");
    expect(saved.knownServerIdx).toEqual([0, 1]);
    expect(saved.drafts).toEqual([
      expect.objectContaining({ name: "Delta Corp", price: "400", _serverIdx: 1 }),
    ]);
    first.unmount();

    // The server now serves [Ara, Delta]; the snapshot still matches and keeps the edits.
    renderDrafts([ara, delta]);
    expect(within(screen.getByRole("table")).getByText("400.00")).toBeInTheDocument();
    expect(screen.queryByText("Ara Corp")).toBeNull();
  });

  it("ignores a restored portfolio that no longer exists", async () => {
    const pf1 = { id: "pf1", name: "One", brokerage: null, accountHolder: null };
    const pf2 = { id: "pf2", name: "Two", brokerage: null, accountHolder: null };
    const renderWithPortfolios = (portfolioId: string | null) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <DraftReviewClient
            importId="imp1"
            initialPortfolioId={portfolioId}
            drafts={[DRAFT]}
            portfolios={[pf1, pf2]}
          />
        </NextIntlClientProvider>,
      );

    const first = renderWithPortfolios(null);
    editDraftPrice("Apple Inc", "200");
    const saved = JSON.parse(sessionStorage.getItem("pocket:import-review:imp1") ?? "{}");
    first.unmount();

    // The depot stored in the snapshot was deleted before the reload; fall back to the first.
    sessionStorage.setItem(
      "pocket:import-review:imp1",
      JSON.stringify({ ...saved, portfolioId: "deleted-pf" }),
    );
    renderWithPortfolios(null);
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      expect(confirmImport).toHaveBeenCalledWith(
        "imp1",
        [expect.objectContaining({ price: "200" })],
        [],
        "pf1",
        false,
        false,
        [],
      ),
    );
    cleanup();

    // A depot that still exists is adopted from the snapshot.
    sessionStorage.setItem(
      "pocket:import-review:imp1",
      JSON.stringify({ ...saved, portfolioId: "pf2" }),
    );
    renderWithPortfolios(null);
    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );
    await waitFor(() =>
      expect(confirmImport).toHaveBeenLastCalledWith(
        "imp1",
        [expect.objectContaining({ price: "200" })],
        [],
        "pf2",
        false,
        false,
        [],
      ),
    );
  });

  it("writes no snapshot on a clean first visit once the duplicate check settles", async () => {
    let settle: (value: unknown) => void = () => {};
    checkImportDuplicates.mockImplementationOnce(
      () => new Promise((resolve) => (settle = resolve)) as never,
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp1" initialPortfolioId="pf-1" drafts={[DRAFT]} />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(checkImportDuplicates).toHaveBeenCalled());
    settle({ annotations: [] });
    await new Promise((r) => setTimeout(r, 20));
    expect(sessionStorage.getItem("pocket:import-review:imp1")).toBeNull();
  });

  it("keeps reviewing when writing the snapshot fails", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    try {
      renderClient();
      expect(() => editDraftPrice("Apple Inc", "200")).not.toThrow();
      expect(within(screen.getByRole("table")).getByText("200.00")).toBeInTheDocument();
    } finally {
      setItem.mockRestore();
    }
  });
});
