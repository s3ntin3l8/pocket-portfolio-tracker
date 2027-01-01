import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes } from "react";
import messages from "../messages/en.json";
import type {
  ImportClient,
  ImportContract,
  ImportDraft,
  ImportResult,
} from "../src/components/import-flow/types";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  Link: ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props} />
  ),
}));

const api = {
  listImports: vi.fn(),
  getTrConnection: vi.fn(),
  getIbkrConnection: vi.fn(),
  syncTr: vi.fn(async () => ({ queued: true })),
  syncIbkr: vi.fn(async () => ({ queued: true })),
  discardImport: vi.fn(async () => undefined),
  updateImportPortfolio: vi.fn(async () => ({})),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));

// The inline review is the existing `ReviewStep`, tested on its own.
vi.mock("@/components/import-flow/flow-review", () => ({
  FlowReview: ({
    flow,
  }: {
    flow: {
      drafts: unknown[];
      groups: Map<string, string>;
      portfolioByImport: Map<string, string>;
    };
  }) => (
    <div data-testid="flow-review" data-targets={[...flow.portfolioByImport.values()].join(",")}>
      {flow.drafts.length} drafts from {flow.groups.size} files
    </div>
  ),
}));

import { Dialog } from "../src/components/ui/dialog";
import { AddOverlay } from "../src/components/add-flow/add-overlay";
import { ImportWorkspace } from "../src/components/import-flow/import-workspace";
import { syncStatusLine, waitingImports } from "../src/components/import-flow/import-side";

const T = messages.Import.workspace;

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

const PORTFOLIOS = [
  { id: "p1", name: "Main depot", brokerage: "Sample Broker", accountHolder: null },
  { id: "p2", name: "Second depot", brokerage: "Other Broker", accountHolder: null },
];

const result = (importId: string, extra: Partial<ImportResult> = {}): ImportResult => ({
  importId,
  drafts: [DRAFT],
  contracts: [],
  errors: [],
  ...extra,
});

function makeClient(byName: Record<string, ImportResult | Error>): ImportClient {
  const answer = async (name: string) => {
    const r = byName[name];
    if (r instanceof Error) throw r;
    return r ?? result("x");
  };
  return {
    importScreenshot: vi.fn(
      (file: File | Blob, _force?: boolean, _batch?: string, _depot?: string) =>
        answer((file as File).name),
    ),
    importCsv: vi.fn((_c: string, filename?: string) => answer(filename ?? "")),
    confirmImport: vi.fn(),
    materializeImport: vi.fn(),
    checkAccounts: vi.fn(async () => ({ mismatches: [] })),
    uploadDocument: vi.fn(async () => ({ id: "d", duplicate: false })),
  } as unknown as ImportClient;
}

function renderWorkspace(
  client: ImportClient,
  extra: { onBusyChange?: (b: boolean) => void; initialFiles?: File[] } = {},
) {
  const close = vi.fn();
  const workspace = (portfolios = PORTFOLIOS, defaultPortfolioId = "p1") => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open>
        <AddOverlay flow="import" onFlowChange={vi.fn()} onClose={close}>
          <ImportWorkspace
            client={client}
            portfolios={portfolios}
            defaultPortfolioId={defaultPortfolioId}
            onBusyChange={extra.onBusyChange}
            initialFiles={extra.initialFiles}
          />
        </AddOverlay>
      </Dialog>
    </NextIntlClientProvider>
  );
  const utils = render(workspace());
  return {
    ...utils,
    close,
    refreshPortfolios: (portfolios: typeof PORTFOLIOS, defaultPortfolioId: string) =>
      utils.rerender(workspace(portfolios, defaultPortfolioId)),
  };
}

const png = (name: string) => new File(["x"], name, { type: "image/png" });

function pick(files: File[]) {
  const input = document.querySelector<HTMLInputElement>(
    'input[type="file"][accept=".csv,text/csv,image/png,image/jpeg,image/webp,application/pdf"]',
  )!;
  fireEvent.change(input, { target: { files } });
}

/** The overlay's header line as a body wrote it (jsdom does not apply the CSS that hides the
 *  shell's default line next to it). */
const headerLine = () => document.querySelector("[data-add-line]")?.textContent;
const dialog = () => screen.getByRole("dialog", { name: messages.AddFlow.title.import });

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  api.listImports.mockReset().mockResolvedValue([]);
  api.getTrConnection.mockReset().mockResolvedValue({ status: "disconnected", portfolioId: null });
  api.getIbkrConnection
    .mockReset()
    .mockResolvedValue({ status: "disconnected", portfolioId: null });
  api.syncTr.mockClear();
  api.discardImport.mockClear();
  api.updateImportPortfolio.mockClear();
});

describe("ImportWorkspace, empty", () => {
  it("is one drop target with the accepted kinds, the parsers and the phone pickers", async () => {
    renderWorkspace(makeClient({}));
    expect(screen.getByText(T.dropTitle)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: T.choose })).toBeInTheDocument();
    const accepted = screen.getByRole("list", { name: T.acceptedLabel });
    expect(within(accepted).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText(T.parsers)).toBeInTheDocument();
    // Three native pickers, each its own input (camera, photos, files).
    expect(screen.getByLabelText(T.takePhotoLabel)).toHaveAttribute("capture", "environment");
    expect(screen.getByLabelText(T.photosLabel)).toHaveAttribute(
      "accept",
      "image/png,image/jpeg,image/webp",
    );
    expect(screen.getByLabelText(T.filesLabel)).toHaveAttribute(
      "accept",
      ".csv,text/csv,application/pdf",
    );
    // The shell's default line, the note in the footer, no Review yet.
    expect(dialog()).toHaveAccessibleDescription(messages.AddFlow.line.import);
    expect(headerLine()).toBe("");
    expect(screen.getByText(T.note)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    // Broker sync with nothing connected: only the way to Settings.
    expect(await screen.findByRole("link", { name: T.sync.connect })).toHaveAttribute(
      "href",
      "/settings/maintenance",
    );
    expect(screen.queryByText(T.sync.others)).toBeNull();
  });
});

describe("ImportWorkspace, the queue", () => {
  it("uses the refreshed default to review a file after its selected depot is deleted", async () => {
    const { refreshPortfolios } = renderWorkspace(makeClient({ "a.png": result("imp-a") }));
    pick([png("a.png")]);
    const picker = await screen.findByRole("button", { name: "Import a.png into" });
    fireEvent.keyDown(picker, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: /Second depot/u }));

    const newDefault = { ...PORTFOLIOS[0]!, id: "p3", name: "New default" };
    refreshPortfolios([PORTFOLIOS[0]!, newDefault], newDefault.id);
    expect(picker).toHaveTextContent(newDefault.name);
    fireEvent.click(await screen.findByRole("button", { name: /^Review/u }));
    expect(push).toHaveBeenCalledWith("/transactions/import/imp-a?portfolio=p3");
  });

  it("lists each file with what happened and hands one file to its review page", async () => {
    const onBusyChange = vi.fn();
    const { close } = renderWorkspace(makeClient({ "a.png": result("imp-a") }), { onBusyChange });
    pick([png("a.png")]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(within(list).getByText("a.png")).toBeInTheDocument();
    expect(within(list).getByText(T.status.reading)).toBeInTheDocument();
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(true));

    expect(await within(list).findByText("1 transaction found")).toBeInTheDocument();
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(within(list).getByText(T.kind.image)).toBeInTheDocument();
    expect(within(list).getByText(T.notDetected)).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Import a.png into" })).toBeInTheDocument();
    expect(headerLine()).toBe("1 file · 1 draft found");

    fireEvent.click(screen.getByRole("button", { name: "Review 1 draft" }));
    expect(close).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/transactions/import/imp-a?portfolio=p1");
  });

  it("shows a detected depot and hands it to the review page", async () => {
    renderWorkspace(makeClient({ "b.pdf": result("imp-b", { matchedPortfolioId: "p2" }) }));
    pick([new File(["%PDF"], "b.pdf", { type: "application/pdf" })]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(await within(list).findByText(T.detected)).toBeInTheDocument();
    expect(within(list).getByText("Second depot")).toBeInTheDocument();
    expect(within(list).getByText("PDF · Other Broker")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review 1 draft" }));
    expect(push).toHaveBeenCalledWith("/transactions/import/imp-b?portfolio=p2");
  });

  it("opens the batch page for several files and keeps gold contracts inline", async () => {
    const onBusyChange = vi.fn();
    renderWorkspace(
      makeClient({
        "a.png": result("imp-a"),
        "b.png": result("imp-b", { drafts: [DRAFT, DRAFT], matchedPortfolioId: "p3" }),
      }),
      { onBusyChange },
    );
    pick([png("a.png"), png("b.png")]);
    const review = await screen.findByRole("button", { name: "Review 3 drafts" });
    expect(headerLine()).toBe("2 files · 3 drafts found");
    fireEvent.click(review);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toMatch(/^\/transactions\/import\/batch\/[0-9a-f-]+$/);
    expect(screen.queryByTestId("flow-review")).toBeNull();
  });

  it("reviews a batch inline when a file reused an earlier draft import", async () => {
    renderWorkspace(
      makeClient({
        "a.png": result("imp-a", { alreadyExists: true }),
        "b.png": result("imp-b"),
      }),
    );
    pick([png("a.png"), png("b.png")]);
    fireEvent.click(await screen.findByRole("button", { name: "Review 2 drafts" }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("flow-review")).toBeInTheDocument();
  });

  it("reviews a batch inline when no batch id can be made (insecure context)", async () => {
    vi.stubGlobal("crypto", { ...globalThis.crypto, randomUUID: undefined });
    try {
      renderWorkspace(makeClient({ "a.png": result("imp-a"), "b.png": result("imp-b") }));
      pick([png("a.png"), png("b.png")]);
      fireEvent.click(await screen.findByRole("button", { name: "Review 2 drafts" }));
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByTestId("flow-review")).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reviews a batch with a gold contract inline, in each file's own depot", async () => {
    const contract = { currency: "IDR", grams: "1" } as unknown as ImportContract;
    const onBusyChange = vi.fn();
    renderWorkspace(
      makeClient({
        "a.png": result("imp-a", { contracts: [contract] }),
        "b.png": result("imp-b", { matchedPortfolioId: "p2", portfolioId: "p2" }),
      }),
      { onBusyChange },
    );
    pick([png("a.png"), png("b.png")]);
    fireEvent.click(await screen.findByRole("button", { name: "Review 3 drafts" }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("flow-review")).toHaveAttribute("data-targets", "p1,p2");
    // Reviewing keeps Escape from closing the overlay.
    expect(onBusyChange).toHaveBeenLastCalledWith(true);
  });

  it("gives each file its own depot and moves only that import", async () => {
    const client = makeClient({ "a.png": result("imp-a"), "b.png": result("imp-b") });
    renderWorkspace(client);
    pick([png("a.png"), png("b.png")]);
    const list = screen.getByRole("list", { name: T.listLabel });
    const pickerB = await within(list).findByRole("button", { name: "Import b.png into" });
    expect(client.importScreenshot).toHaveBeenCalledWith(
      expect.any(File),
      false,
      expect.anything(),
      "p1",
    );
    fireEvent.keyDown(pickerB, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: /Second depot/u }));
    await waitFor(() => expect(api.updateImportPortfolio).toHaveBeenCalledTimes(1));
    expect(api.updateImportPortfolio).toHaveBeenCalledWith("imp-b", "p2");
    expect(within(list).getByRole("button", { name: "Import b.png into" })).toHaveTextContent(
      "Second depot",
    );
    expect(within(list).getByRole("button", { name: "Import a.png into" })).toHaveTextContent(
      "Main depot",
    );
  });

  it("names the broker the parse detected and dates a duplicate", async () => {
    renderWorkspace(
      makeClient({
        "a.csv": result("imp-a", { detectedBroker: "DKB" }),
        "d.csv": result("imp-d", {
          alreadyConfirmed: true,
          existingImport: { id: "old", status: "confirmed", createdAt: "2026-03-05T10:00:00Z" },
        }),
      }),
    );
    pick([
      new File(["x"], "a.csv", { type: "text/csv" }),
      new File(["x"], "d.csv", { type: "text/csv" }),
    ]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(await within(list).findByText("CSV · DKB")).toBeInTheDocument();
    expect(
      await within(list).findByText(/Already imported on .*2026.* · nothing new/u),
    ).toBeInTheDocument();
  });

  it("says what went wrong, and parses a file imported before again on Import anyway", async () => {
    const client = makeClient({
      "dup.png": result("imp-dup", { alreadyConfirmed: true }),
      "empty.png": result("imp-e", { drafts: [] }),
      "bad.png": Object.assign(new Error("x"), { status: 413 }),
    });
    renderWorkspace(client);
    pick([png("dup.png"), png("empty.png"), png("bad.png")]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(await within(list).findByText(T.status.duplicate)).toBeInTheDocument();
    expect(await within(list).findByText(T.status.empty)).toBeInTheDocument();
    expect(await within(list).findByText(T.status.failed)).toBeInTheDocument();
    expect(within(list).getByText(messages.Import.errors.tooLarge)).toBeInTheDocument();
    expect(headerLine()).toBe("3 files · 0 drafts found · 1 already imported");
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();

    (client.importScreenshot as ReturnType<typeof vi.fn>).mockResolvedValueOnce(result("imp-new"));
    fireEvent.click(within(list).getByRole("button", { name: T.importAnyway }));
    expect(await within(list).findByText("1 transaction found")).toBeInTheDocument();
    expect(client.importScreenshot).toHaveBeenLastCalledWith(
      expect.any(File),
      true,
      expect.anything(),
      "p1",
    );
  });

  it("reviews a file added twice once, and lets a report's depot be chosen before it is saved", async () => {
    const client = makeClient({
      "a.png": result("imp-a"),
      "cert.pdf": result("", { isReport: true, reportTitle: "Tax certificate" }),
    });
    renderWorkspace(client);
    pick([png("a.png"), png("a.png"), new File(["%PDF"], "cert.pdf", { type: "application/pdf" })]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(await within(list).findByText(T.status.same)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review 1 draft" })).toBeInTheDocument();
    const report = (await within(list).findByText(/Tax certificate/)).closest("li")!;
    // Not saved yet: its depot is picked on the row first.
    expect(client.uploadDocument).not.toHaveBeenCalled();
    fireEvent.keyDown(within(report).getByRole("button", { name: /Import cert.pdf into/ }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /Second depot/u }));
    fireEvent.click(within(report).getByRole("button", { name: T.saveReport }));
    await waitFor(() =>
      expect(client.uploadDocument).toHaveBeenCalledWith(expect.any(File), {
        category: "tax_report",
        taxYear: undefined,
        portfolioId: "p2",
      }),
    );
    // Saved: a fixed chip, not the picker.
    await waitFor(() => expect(within(report).getByText(/Saved to Documents/)).toBeInTheDocument());
    expect(within(report).getByText("Second depot")).toBeInTheDocument();
    expect(within(report).queryByRole("button", { name: /Import cert.pdf into/ })).toBeNull();
    expect(api.updateImportPortfolio).not.toHaveBeenCalled();
  });

  it("removes a file and discards the draft it made", async () => {
    renderWorkspace(makeClient({ "a.png": result("imp-a") }));
    pick([png("a.png")]);
    const list = screen.getByRole("list", { name: T.listLabel });
    await within(list).findByText("1 transaction found");
    fireEvent.click(within(list).getByRole("button", { name: "Remove a.png" }));
    expect(api.discardImport).toHaveBeenCalledWith("imp-a");
    expect(screen.queryByRole("list", { name: T.listLabel })).toBeNull();
    expect(screen.getByText(T.dropTitle)).toBeInTheDocument();
  });

  it("takes a pasted screenshot and a shared one", async () => {
    renderWorkspace(makeClient({}), { initialFiles: [png("shared.png")] });
    const list = await screen.findByRole("list", { name: T.listLabel });
    expect(within(list).getByText("shared.png")).toBeInTheDocument();

    const paste = new Event("paste", { bubbles: true }) as Event & {
      clipboardData: { files: File[] };
    };
    paste.clipboardData = { files: [png("pasted.png")] };
    act(() => {
      document.dispatchEvent(paste);
    });
    expect(within(list).getByText("pasted.png")).toBeInTheDocument();
  });

  it("is a drop target across the whole body", async () => {
    renderWorkspace(makeClient({}));
    const body = document.querySelector<HTMLElement>("[data-add-body]")!;
    const drag = (type: string, files: File[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: unknown;
      };
      e.dataTransfer = {
        types: ["Files"],
        items: files.map(() => ({ kind: "file" })),
        files,
        dropEffect: "none",
      };
      act(() => {
        body.dispatchEvent(e);
      });
      return e;
    };
    const over = drag("dragover", [png("1.png"), png("2.png")]);
    expect(over.defaultPrevented).toBe(true);
    expect(screen.getByText("Release to add 2 files")).toBeInTheDocument();
    drag("drop", [png("1.png"), png("2.png")]);
    const list = screen.getByRole("list", { name: T.listLabel });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText("Release to add 2 files")).toBeNull();
  });
});

describe("ImportWorkspace, the side column", () => {
  it("lists earlier drafts waiting for review and opens one", async () => {
    api.listImports.mockResolvedValue([
      {
        id: "w1",
        portfolioId: "p1",
        parser: "dkb",
        status: "draft",
        count: 4,
        batchId: null,
        createdAt: "2026-10-01T10:00:00Z",
        document: null,
        originalFilename: "statement.pdf",
      },
      {
        id: "w2",
        portfolioId: "p1",
        parser: "pytr",
        status: "draft",
        count: 2,
        batchId: null,
        createdAt: "2026-10-01T10:00:00Z",
        document: null,
        originalFilename: null,
      },
      {
        id: "w3",
        portfolioId: "p1",
        parser: "csv",
        status: "confirmed",
        count: 2,
        batchId: null,
        createdAt: "2026-10-01T10:00:00Z",
        document: null,
        originalFilename: "old.csv",
      },
    ]);
    const { close } = renderWorkspace(makeClient({}));
    expect(await screen.findByRole("heading", { name: T.waiting.title })).toBeInTheDocument();
    expect(screen.getByText("4 drafts from 1 earlier import")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /statement\.pdf/ });
    // Depot and date both shown in full: the line wraps instead of cutting the depot.
    expect(link).toHaveTextContent(/Main depot · Oct 1/);
    expect(link).toHaveAttribute("href", "/transactions/import/w1");
    fireEvent.click(link);
    expect(close).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/transactions/import/w1");
  });

  it("labels an ai draft row with Transactions.sources.ai (Assistant), not sources.manual", async () => {
    api.listImports.mockResolvedValue([
      {
        id: "w-ai",
        portfolioId: "p1",
        parser: "ai",
        status: "draft",
        count: 2,
        batchId: null,
        createdAt: "2026-10-01T10:00:00Z",
        document: null,
        originalFilename: null,
      },
    ]);
    renderWorkspace(makeClient({}));
    expect(await screen.findByRole("heading", { name: T.waiting.title })).toBeInTheDocument();
    const link = screen.getByRole("link", {
      name: new RegExp(messages.Transactions.sources.ai),
    });
    expect(link).toHaveAttribute("href", "/transactions/import/w-ai");
    expect(link).not.toHaveTextContent(messages.Transactions.sources.manual);
  });

  it("offers Sync now on a working connection and Renew login on an expired one", async () => {
    api.getTrConnection.mockResolvedValue({
      status: "expired",
      portfolioId: "p1",
      lastSyncAt: "2026-10-01T10:00:00Z",
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      pairingMethod: null,
    });
    api.getIbkrConnection.mockResolvedValue({
      status: "connected",
      portfolioId: "p2",
      flexAccountId: null,
      lastSyncAt: null,
      lastError: null,
      lastReconciliation: null,
      syncing: false,
    });
    renderWorkspace(makeClient({}));
    const renew = await screen.findByRole("link", { name: T.sync.renew });
    expect(renew).toHaveAttribute("href", "/accounts/depot/p1#connection");
    expect(screen.getByText(/^Trade Republic · Login expired · last synced/)).toBeInTheDocument();
    // Each connection is named by its depot, the broker on the line below.
    expect(screen.getByText("Main depot")).toBeInTheDocument();
    expect(screen.getByText(`Interactive Brokers · ${T.sync.neverSynced}`)).toBeInTheDocument();
    expect(screen.getByText(T.sync.others)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: T.sync.now }));
    expect(api.syncIbkr).toHaveBeenCalled();
    expect(screen.getByText(`Interactive Brokers · ${T.sync.syncing}`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: T.sync.now })).toBeDisabled();

    fireEvent.click(renew);
    expect(push).toHaveBeenCalledWith("/accounts/depot/p1#connection");
  });
});

describe("waitingImports", () => {
  it("keeps drafts with rows, not sync imports or this queue's own", () => {
    const base = {
      portfolioId: null,
      confidence: null,
      batchId: null,
      createdAt: "",
      document: null,
      originalFilename: null,
    };
    const rows = [
      { ...base, id: "a", parser: "csv", status: "draft" as const, count: 2 },
      { ...base, id: "b", parser: "csv", status: "draft" as const, count: 0 },
      { ...base, id: "c", parser: "ibkr", status: "draft" as const, count: 3 },
      { ...base, id: "d", parser: "csv", status: "draft" as const, count: 1 },
    ];
    expect(waitingImports(rows, new Set(["d"])).map((r) => r.id)).toEqual(["a"]);
  });
});

describe("syncStatusLine", () => {
  it("names the broker before the state when the depot has its own name", () => {
    expect(syncStatusLine("Trade Republic", "Main depot", "Synced Oct 1")).toBe(
      "Trade Republic · Synced Oct 1",
    );
  });

  it("leaves the broker out when the depot is named after it", () => {
    expect(syncStatusLine("Trade Republic", "Trade Republic", "Login expired")).toBe(
      "Login expired",
    );
    expect(syncStatusLine("Interactive Brokers", " interactive brokers ", "Syncing…")).toBe(
      "Syncing…",
    );
  });

  it("is the state alone when there is no depot (the broker is the row's title)", () => {
    expect(syncStatusLine("Trade Republic", undefined, "Not synced yet")).toBe("Not synced yet");
  });
});
