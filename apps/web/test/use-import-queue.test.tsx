import { describe, it, expect, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { ApiError } from "@portfolio/api-client";
import { onImportChanged } from "@/lib/import-events";
import {
  attentionCount,
  costBasisCount,
  fileKind,
  reviewCount,
  useImportQueue,
  type QueueRow,
} from "../src/components/import-flow/use-import-queue";
import type { ImportClient, ImportDraft, ImportResult } from "../src/components/import-flow/types";
import { IMPORT_CONCURRENCY } from "../src/lib/promise-pool";

const DRAFT: ImportDraft = {
  assetClass: "equity",
  action: "buy",
  name: "Sample Equity",
  quantity: "1",
  unit: "shares",
  price: "10",
  currency: "EUR",
  executedAt: "2026-03-01",
  confidence: 1,
};

const png = (name: string) => new File(["x"], name, { type: "image/png" });
const csv = (name: string) => new File(["date,action\n"], name, { type: "text/csv" });
const pdf = (name: string) => new File(["%PDF"], name, { type: "application/pdf" });

function ok(importId: string, extra: Partial<ImportResult> = {}): ImportResult {
  return { importId, drafts: [DRAFT], contracts: [], errors: [], ...extra };
}

/** A client whose parses resolve only when the test says so, one deferred per call. */
function deferredClient() {
  const calls: {
    name: string;
    force?: boolean;
    batchId?: string;
    portfolioId?: string;
    resolve: (r: ImportResult) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const parse = (name: string, force?: boolean, batchId?: string, portfolioId?: string) =>
    new Promise<ImportResult>((resolve, reject) =>
      calls.push({ name, force, batchId, portfolioId, resolve, reject }),
    );
  const client: ImportClient = {
    importScreenshot: vi.fn(
      (file: File | Blob, force?: boolean, batchId?: string, portfolioId?: string) =>
        parse((file as File).name, force, batchId, portfolioId),
    ),
    importCsv: vi.fn(
      (
        _c: string,
        filename?: string,
        _f?: unknown,
        force?: boolean,
        batchId?: string,
        portfolioId?: string,
      ) => parse(filename ?? "", force, batchId, portfolioId),
    ),
    confirmImport: vi.fn(),
    materializeImport: vi.fn(),
    checkAccounts: vi.fn(),
    uploadDocument: vi.fn(async () => ({ id: "doc", duplicate: false })),
  } as unknown as ImportClient;
  return { client, calls };
}

/** Makes the next discard stay on its way until the test settles or fails it. */
function holdNextDiscard(discardImport: ReturnType<typeof setup>["discardImport"]) {
  const held = { settle: () => undefined as void, fail: (_err: unknown) => undefined as void };
  discardImport.mockImplementationOnce(
    () =>
      new Promise<undefined>((resolve, reject) => {
        held.settle = () => resolve(undefined);
        held.fail = reject;
      }),
  );
  return held;
}

function setup(client: ImportClient, extra: { onAdded?: (n: number) => void } = {}) {
  const discardImport = vi.fn(async () => undefined);
  const updateImportPortfolio = vi.fn(async (_importId: string, _portfolioId: string) => ({}));
  const hook = renderHook(() =>
    useImportQueue({
      client,
      getTargetPortfolioId: () => "p1",
      updateImportPortfolio,
      discardImport,
      onAdded: extra.onAdded,
    }),
  );
  return { ...hook, discardImport, updateImportPortfolio };
}

const row = (rows: QueueRow[], name: string) => rows.find((r) => r.file.name === name)!;

describe("fileKind", () => {
  it("tells screenshots, PDFs and CSV apart", () => {
    expect(fileKind(png("a.png"))).toBe("image");
    expect(fileKind(pdf("a.pdf"))).toBe("pdf");
    expect(fileKind(new File(["x"], "A.PDF"))).toBe("pdf");
    expect(fileKind(csv("a.csv"))).toBe("csv");
    expect(
      fileKind(new File(["x"], "Transactions.csv", { type: "text/comma-separated-values" })),
    ).toBe("csv");
    expect(
      fileKind(
        new File(["x"], "shared.comma-separated-values", {
          type: "text/comma-separated-values",
        }),
      ),
    ).toBe("csv");
  });
});

describe("useImportQueue", () => {
  it("parses every file into a row with what happened to it, in one batch", async () => {
    const { client, calls } = deferredClient();
    const onAdded = vi.fn();
    const { result } = setup(client, { onAdded });

    act(() =>
      result.current.addFiles([
        png("drafts.png"),
        csv("dup.csv"),
        png("empty.png"),
        pdf("report.pdf"),
      ]),
    );
    expect(result.current.rows.map((r) => r.status)).toEqual([
      "reading",
      "reading",
      "reading",
      "reading",
    ]);
    expect(result.current.reading).toBe(4);
    await waitFor(() => expect(calls).toHaveLength(4));
    // One batch id for the whole queue.
    expect(new Set(calls.map((c) => c.batchId)).size).toBe(1);

    const call = (name: string) => calls.find((c) => c.name === name)!;
    await act(async () => {
      call("drafts.png").resolve(
        ok("i1", {
          drafts: [DRAFT, { ...DRAFT, action: "transfer_in", attention: ["needs_cost_basis"] }],
        }),
      );
      call("dup.csv").resolve(ok("i2", { alreadyConfirmed: true }));
      call("empty.png").resolve(ok("i3", { drafts: [] }));
      call("report.pdf").resolve(ok("", { isReport: true, reportTitle: "Tax certificate 2025" }));
    });

    const rows = result.current.rows;
    expect(row(rows, "drafts.png").status).toBe("drafts");
    expect(reviewCount(row(rows, "drafts.png"))).toBe(2);
    expect(attentionCount(row(rows, "drafts.png"))).toBe(1);
    expect(costBasisCount(row(rows, "drafts.png"))).toBe(1);
    expect(row(rows, "dup.csv").status).toBe("duplicate");
    expect(row(rows, "empty.png").status).toBe("empty");
    expect(row(rows, "report.pdf")).toMatchObject({
      status: "report",
      reportTitle: "Tax certificate 2025",
    });
    // A report is read, not saved: its depot is picked on the row first.
    expect(client.uploadDocument).not.toHaveBeenCalled();
    expect(result.current.reading).toBe(0);
    expect(result.current.drafts).toBe(2);
    expect(result.current.duplicates).toBe(1);
    expect(result.current.outcomes()).toEqual([
      expect.objectContaining({ status: "ok", importId: "i1", filename: "drafts.png" }),
    ]);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("marks a file written straight in, a failed read and a report that could not be saved", async () => {
    const { client, calls } = deferredClient();
    (client.uploadDocument as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("no"));
    const onAdded = vi.fn();
    const { result } = setup(client, { onAdded });
    act(() => result.current.addFiles([pdf("tr.pdf"), png("bad.png"), pdf("report.pdf")]));
    await waitFor(() => expect(calls).toHaveLength(3));
    await act(async () => {
      calls[0]!.resolve(ok("i1", { materialized: true, materializedCount: 5, drafts: [] }));
      calls[1]!.reject(new ApiError(413, "{}"));
      calls[2]!.resolve(ok("", { isReport: true }));
    });
    await act(async () => result.current.saveReport(result.current.rows[2]!.id));
    const rows = result.current.rows;
    expect(row(rows, "tr.pdf")).toMatchObject({ status: "added", addedCount: 5 });
    expect(onAdded).toHaveBeenCalledWith(5);
    expect(row(rows, "bad.png")).toMatchObject({ status: "failed", reason: "tooLarge" });
    // The row stays a report, so saving can be retried.
    expect(row(rows, "report.pdf")).toMatchObject({ status: "report", saveError: true });
    expect(result.current.drafts).toBe(0);
  });

  it(`reads at most ${IMPORT_CONCURRENCY} files at once, across additions`, async () => {
    const { client, calls } = deferredClient();
    const { result } = setup(client);
    act(() => result.current.addFiles([png("1.png"), png("2.png"), png("3.png")]));
    act(() => result.current.addFiles([png("4.png"), png("5.png"), png("6.png")]));
    await waitFor(() => expect(calls).toHaveLength(IMPORT_CONCURRENCY));
    await act(async () => calls[0]!.resolve(ok("i1")));
    await waitFor(() => expect(calls).toHaveLength(IMPORT_CONCURRENCY + 1));
    expect(result.current.reading).toBe(5);
  });

  it("parses a file imported before again with force on Import anyway", async () => {
    const { client, calls } = deferredClient();
    const { result } = setup(client);
    act(() => result.current.addFiles([csv("dup.csv")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0]!.resolve(ok("i1", { alreadyConfirmed: true })));
    const id = result.current.rows[0]!.id;
    act(() => result.current.importAnyway(id));
    expect(result.current.rows[0]!.status).toBe("reading");
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.force).toBe(true);
    await act(async () => calls[1]!.resolve(ok("i2")));
    expect(result.current.rows[0]!.status).toBe("drafts");
  });

  it("discards the draft a removed file made, but not one that predates the queue", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("new.png"), png("old.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => {
      calls[0]!.resolve(ok("fresh"));
      calls[1]!.resolve(ok("earlier", { alreadyExists: true }));
    });
    act(() => result.current.remove(row(result.current.rows, "new.png").id));
    act(() => result.current.remove(row(result.current.rows, "old.png").id));
    expect(discardImport).toHaveBeenCalledTimes(1);
    expect(discardImport).toHaveBeenCalledWith("fresh");
    expect(result.current.rows).toHaveLength(0);
  });

  it("discards the result of a file removed while it was being read", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).not.toHaveBeenCalled();
    await act(async () => calls[0]!.resolve(ok("late")));
    expect(discardImport).toHaveBeenCalledWith("late");
    expect(result.current.rows).toHaveLength(0);
  });

  it("does not start a file removed before its turn", async () => {
    const { client, calls } = deferredClient();
    const { result } = setup(client);
    const files = Array.from({ length: IMPORT_CONCURRENCY + 1 }, (_, i) => png(`${i}.png`));
    act(() => result.current.addFiles(files));
    await waitFor(() => expect(calls).toHaveLength(IMPORT_CONCURRENCY));
    act(() => result.current.remove(row(result.current.rows, `${IMPORT_CONCURRENCY}.png`).id));
    await act(async () => calls[0]!.resolve(ok("i0")));
    expect(calls).toHaveLength(IMPORT_CONCURRENCY);
  });

  it("ignores an empty pick", () => {
    const { client } = deferredClient();
    const { result } = setup(client);
    act(() => result.current.addFiles([]));
    expect(result.current.rows).toHaveLength(0);
  });

  it("counts, reviews and keeps one draft import added twice", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("a.png"), png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    // Both parses ran at once, so the API answered both with the same import.
    await act(async () => {
      calls[0]!.resolve(ok("shared"));
      calls[1]!.resolve(ok("shared"));
    });
    const [first, second] = result.current.rows;
    expect(first!.status).toBe("drafts");
    expect(second!.status).toBe("same");
    expect(result.current.drafts).toBe(1);
    expect(result.current.outcomes()).toHaveLength(1);

    // Removing the row that holds it hands the drafts to the other one.
    act(() => result.current.remove(first!.id));
    expect(discardImport).not.toHaveBeenCalled();
    expect(result.current.rows[0]).toMatchObject({ id: second!.id, status: "drafts" });
    expect(result.current.drafts).toBe(1);

    // The last one discards it.
    act(() => result.current.remove(second!.id));
    expect(discardImport).toHaveBeenCalledWith("shared");
  });

  it("discards a draft import the queue made, after the same file came back as existing", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0]!.resolve(ok("shared")));
    // Added again later: the API answers with the import the first row made.
    act(() => result.current.addFiles([png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1]!.resolve(ok("shared", { alreadyExists: true })));
    expect(result.current.rows[1]!.status).toBe("same");
    act(() => result.current.remove(result.current.rows[0]!.id));
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).toHaveBeenCalledWith("shared");
  });

  it("reads a file again rather than adopt the draft import a removed row of it discarded", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    const discarding = holdNextDiscard(discardImport);
    act(() => result.current.addFiles([png("a.png")]));
    act(() => result.current.addFiles([png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[0]!.resolve(ok("shared")));
    // The holder is removed while the second row is still reading: its import is discarded.
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).toHaveBeenCalledWith("shared");
    // The API answered the second row before the discard landed: it waits for the discard.
    await act(async () => calls[1]!.resolve(ok("shared", { alreadyExists: true })));
    expect(calls).toHaveLength(2);
    await act(async () => discarding.settle());
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]!.force).toBe(false);
    expect(result.current.rows[0]!.status).toBe("reading");
    await act(async () => calls[2]!.resolve(ok("fresh")));
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.rows[0]).toMatchObject({ status: "drafts" });
    expect(result.current.rows[0]!.result!.importId).toBe("fresh");
    expect(discardImport).toHaveBeenCalledTimes(1);
    // The fresh import belongs to this queue: removing its row discards it.
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).toHaveBeenLastCalledWith("fresh");
  });

  it("reads a file again when the row that answered first is removed before the other answers", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("a.png"), png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    // The second row answers first and holds the import; the first is still reading.
    await act(async () => calls[1]!.resolve(ok("shared")));
    const [first, second] = result.current.rows;
    expect(first!.status).toBe("reading");
    expect(second!.status).toBe("drafts");
    act(() => result.current.remove(second!.id));
    expect(discardImport).toHaveBeenCalledWith("shared");
    await act(async () => calls[0]!.resolve(ok("shared", { alreadyExists: true })));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]!.force).toBe(false);
    await act(async () => calls[2]!.resolve(ok("fresh")));
    expect(result.current.rows).toEqual([
      expect.objectContaining({ id: first!.id, status: "drafts" }),
    ]);
    expect(result.current.rows[0]!.result!.importId).toBe("fresh");
    expect(discardImport).toHaveBeenCalledTimes(1);
  });

  it("holds the import again when its discard failed", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    const discarding = holdNextDiscard(discardImport);
    act(() => result.current.addFiles([png("a.png"), png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[0]!.resolve(ok("shared")));
    act(() => result.current.remove(result.current.rows[0]!.id));
    // The second row answers while the discard is still on its way, and the discard fails.
    await act(async () => calls[1]!.resolve(ok("shared", { alreadyExists: true })));
    expect(calls).toHaveLength(2);
    await act(async () => discarding.fail(new Error("offline")));
    // Read again, and the import is still there: the row holds it.
    await waitFor(() => expect(calls).toHaveLength(3));
    await act(async () => calls[2]!.resolve(ok("shared", { alreadyExists: true })));
    expect(result.current.rows[0]).toMatchObject({ status: "drafts" });
    expect(result.current.rows[0]!.result!.importId).toBe("shared");
    // The queue made it, so removing the row that holds it now discards it.
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).toHaveBeenCalledTimes(2);
    expect(discardImport).toHaveBeenLastCalledWith("shared");
  });

  it("reads a file again for each import of it the queue discarded while it was reading", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("a.png"), png("a.png"), png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(3));
    const [, b, c] = result.current.rows;
    await act(async () => calls[0]!.resolve(ok("shared")));
    act(() => result.current.remove(result.current.rows[0]!.id));
    // Both other rows answered with it: each reads the file again (calls 3 and 4).
    await act(async () => calls[1]!.resolve(ok("shared", { alreadyExists: true })));
    await act(async () => calls[2]!.resolve(ok("shared", { alreadyExists: true })));
    await waitFor(() => expect(calls).toHaveLength(5));
    // The third row gets a fresh import first, and is removed while the discard is on its way.
    await act(async () => calls[4]!.resolve(ok("fresh")));
    expect(row(result.current.rows, "a.png").id).toBe(b!.id);
    const discarding = holdNextDiscard(discardImport);
    act(() => result.current.remove(c!.id));
    expect(discardImport).toHaveBeenLastCalledWith("fresh");
    // The second row's re-read was answered with that import: it waits and reads once more.
    await act(async () => calls[3]!.resolve(ok("fresh", { alreadyExists: true })));
    expect(calls).toHaveLength(5);
    await act(async () => discarding.settle());
    await waitFor(() => expect(calls).toHaveLength(6));
    await act(async () => calls[5]!.resolve(ok("fresher")));
    expect(result.current.rows).toEqual([expect.objectContaining({ id: b!.id, status: "drafts" })]);
    expect(result.current.rows[0]!.result!.importId).toBe("fresher");
  });

  it("does not read a file again when its row is removed while it waits for a discard", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    const discarding = holdNextDiscard(discardImport);
    act(() => result.current.addFiles([png("a.png"), png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[0]!.resolve(ok("shared")));
    act(() => result.current.remove(result.current.rows[0]!.id));
    await act(async () => calls[1]!.resolve(ok("shared", { alreadyExists: true })));
    act(() => result.current.remove(result.current.rows[0]!.id));
    await act(async () => discarding.settle());
    expect(result.current.rows).toHaveLength(0);
    expect(discardImport).toHaveBeenCalledTimes(1);
    // Its place in the pool is free again: a full batch starts at once.
    const files = Array.from({ length: IMPORT_CONCURRENCY }, (_, i) => png(`${i}.png`));
    act(() => result.current.addFiles(files));
    await waitFor(() => expect(calls).toHaveLength(2 + IMPORT_CONCURRENCY));
  });

  it("never discards an import that existed before the queue, even from its holder", async () => {
    const { client, calls } = deferredClient();
    const { result, discardImport } = setup(client);
    act(() => result.current.addFiles([png("old.png")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0]!.resolve(ok("earlier", { alreadyExists: true })));
    act(() => result.current.remove(result.current.rows[0]!.id));
    expect(discardImport).not.toHaveBeenCalled();
  });

  it("does not save a report removed while it was being read", async () => {
    const { client, calls } = deferredClient();
    const { result } = setup(client);
    act(() => result.current.addFiles([pdf("certificate.pdf")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => result.current.remove(result.current.rows[0]!.id));
    await act(async () => calls[0]!.resolve(ok("", { isReport: true })));
    expect(client.uploadDocument).not.toHaveBeenCalled();
  });

  it("saves a report to the depot picked on its row, only when asked", async () => {
    const { client, calls } = deferredClient();
    const { result } = setup(client);
    act(() => result.current.addFiles([pdf("certificate.pdf")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () =>
      calls[0]!.resolve(
        ok("", { isReport: true, reportCategory: "tax_report", reportTaxYear: 2025 }),
      ),
    );
    const id = result.current.rows[0]!.id;
    expect(result.current.rows[0]).toMatchObject({ status: "report", portfolioId: "p1" });
    expect(result.current.rows[0]!.savedTo).toBeUndefined();
    expect(client.uploadDocument).not.toHaveBeenCalled();

    await act(async () => result.current.setDepot(id, "p2"));
    await act(async () => result.current.saveReport(id));
    expect(client.uploadDocument).toHaveBeenCalledWith(expect.any(File), {
      category: "tax_report",
      taxYear: 2025,
      portfolioId: "p2",
    });
    expect(result.current.rows[0]).toMatchObject({ status: "report", savedTo: "p2" });
  });

  it("reads each file for its own depot and moves a draft import with PATCH", async () => {
    const { client, calls } = deferredClient();
    const { result, updateImportPortfolio } = setup(client);
    act(() => result.current.addFiles([png("a.png"), png("b.png")]));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((c) => c.portfolioId)).toEqual(["p1", "p1"]);
    await act(async () => {
      calls[0]!.resolve(ok("i1", { portfolioId: "p1" }));
      calls[1]!.resolve(ok("i2", { portfolioId: "p1" }));
    });
    const [a, b] = result.current.rows;
    await act(async () => result.current.setDepot(b!.id, "p2"));
    expect(updateImportPortfolio).toHaveBeenCalledTimes(1);
    expect(updateImportPortfolio).toHaveBeenCalledWith("i2", "p2");
    expect(result.current.rows.find((r) => r.id === a!.id)!.portfolioId).toBe("p1");
    expect(result.current.rows.find((r) => r.id === b!.id)!.portfolioId).toBe("p2");
    expect(result.current.depotOf("i2")).toBe("p2");
    expect(typeof result.current.batchId()).toBe("string");
  });

  it("takes the depot the API stored, and keeps the old one when a change is refused", async () => {
    const { client, calls } = deferredClient();
    const { result, updateImportPortfolio } = setup(client);
    act(() => result.current.addFiles([png("a.png")]));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () =>
      calls[0]!.resolve(ok("i1", { matchedPortfolioId: "p3", portfolioId: "p3" })),
    );
    expect(result.current.rows[0]!.portfolioId).toBe("p3");
    updateImportPortfolio.mockRejectedValueOnce(new Error("409"));
    await act(async () => result.current.setDepot(result.current.rows[0]!.id, "p2"));
    expect(result.current.rows[0]).toMatchObject({ portfolioId: "p3", depotError: true });
  });

  it("starts nothing new once the overlay is closed", async () => {
    const { client, calls } = deferredClient();
    const { result, unmount } = setup(client);
    const files = Array.from({ length: IMPORT_CONCURRENCY + 2 }, (_, i) => png(`${i}.png`));
    act(() => result.current.addFiles(files));
    await waitFor(() => expect(calls).toHaveLength(IMPORT_CONCURRENCY));
    unmount();
    await act(async () => calls[0]!.resolve(ok("i0")));
    expect(calls).toHaveLength(IMPORT_CONCURRENCY);
  });

  it("announces import changes when a queued discard succeeds, and not when it fails", async () => {
    const changed = vi.fn();
    const unsub = onImportChanged(changed);
    try {
      const { client, calls } = deferredClient();
      const { result, discardImport } = setup(client);
      discardImport.mockRejectedValueOnce(new Error("fail")).mockResolvedValueOnce(undefined);

      act(() => result.current.addFiles([png("a.png"), png("b.png")]));
      await waitFor(() => expect(calls).toHaveLength(2));
      await act(async () => {
        calls[0]!.resolve(ok("imp-fail"));
        calls[1]!.resolve(ok("imp-ok"));
      });

      await act(async () => {
        result.current.remove(result.current.rows[0]!.id);
      });
      expect(changed).not.toHaveBeenCalled();

      await act(async () => {
        result.current.remove(result.current.rows[0]!.id);
      });
      await waitFor(() => expect(changed).toHaveBeenCalledWith("imp-ok"));
    } finally {
      unsub();
    }
  });
});
