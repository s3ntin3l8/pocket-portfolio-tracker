import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { AdminStats, AdminStorageResponse } from "@portfolio/api-client";
import { makeToast, renderIntl, WithFmt } from "./admin-test-utils";

const toast = vi.hoisted(() => ({ current: null as null | ReturnType<typeof makeToast> }));
vi.mock("@/components/ui/save-toast", async (orig) => ({
  ...(await orig<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast.current,
}));

import {
  diskSplit,
  rowsTotal,
  StorageSection,
  TABLES_SHOWN,
  type AdminStorageSectionClient,
} from "../src/components/admin/storage-section";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const STATS: AdminStats = {
  db: {
    sizeBytes: 1.5 * GB,
    tables: Array.from({ length: 10 }, (_, i) => ({
      name: `table_${i}`,
      rows: 1000 * (10 - i),
      sizeBytes: (10 - i) * MB,
    })),
  },
  objectStorage: {
    configured: true,
    provider: "folder",
    objectCount: 3412,
    totalBytes: 2 * GB,
    freeBytes: 40 * GB,
    diskTotalBytes: 120 * GB,
  },
};

const STORAGE: AdminStorageResponse = {
  activeProvider: "folder",
  activeProviderSource: "db",
  s3: {
    endpoint: "",
    endpointSource: "env",
    region: "us-east-1",
    regionSource: "env",
    bucket: "pocket",
    bucketSource: "env",
    accessKeyId: "",
    accessKeyIdSource: "env",
    forcePathStyle: false,
    forcePathStyleSource: "env",
    signedUrlTtl: 3600,
    signedUrlTtlSource: "env",
    hasSecret: true,
    secretHint: "••••9f2e",
    secretSource: "db",
  },
  folder: { path: "/data/storage", pathSource: "db" },
  encryptionEnabled: true,
  secretDecryptFailed: false,
} as AdminStorageResponse;

function makeClient(over: Partial<AdminStorageSectionClient> = {}): AdminStorageSectionClient {
  return {
    updateAdminStorageProviders: vi.fn(async () => STORAGE),
    setAdminStorageS3Secret: vi.fn(async () => STORAGE),
    clearAdminStorageS3Secret: vi.fn(async () => ({
      ...STORAGE,
      s3: { ...STORAGE.s3, hasSecret: false, secretHint: "" },
    })),
    testAdminStorageProvider: vi.fn(async () => ({ ok: true })),
    ...over,
  } as AdminStorageSectionClient;
}

function renderSection(
  client = makeClient(),
  stats: AdminStats | null = STATS,
  storage: AdminStorageResponse | null = STORAGE,
) {
  renderIntl(
    <WithFmt>
      {(fmt) => <StorageSection client={client} stats={stats} storage={storage} fmt={fmt} />}
    </WithFmt>,
  );
  return client;
}

beforeEach(() => {
  toast.current = makeToast();
});

describe("storage helpers", () => {
  it("splits the disk into Pocket's files, other data and free space", () => {
    expect(diskSplit(STATS.objectStorage)).toEqual({
      total: 120 * GB,
      free: 40 * GB,
      pocket: 2 * GB,
      other: 78 * GB,
    });
    expect(diskSplit({ configured: false })).toBeNull();
    expect(diskSplit({ configured: true, provider: "s3" })).toBeNull();
  });

  it("sums rows only when every table reported a count", () => {
    expect(rowsTotal(STATS.db.tables)).toBe(55_000);
    expect(rowsTotal([{ name: "a", rows: null, sizeBytes: 1 }])).toBeNull();
    expect(rowsTotal([])).toBeNull();
  });
});

describe("StorageSection", () => {
  it("shows where the space goes and the largest tables first, the rest behind Show all", () => {
    renderSection();
    expect(screen.getByText("1.50 GB")).toBeInTheDocument();
    expect(screen.getByText("Rows (est.) 55,000")).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: /Storage disk: Pocket files 2.00 GB, other data 78.00 GB, free 40.00 GB/,
      }),
    ).toBeInTheDocument();
    const showAll = screen.getByRole("button", { name: "Show all 10 tables" });
    const root = document.getElementById(showAll.getAttribute("aria-controls")!)!;
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    const table = screen.getByRole("table");
    // At rest the phone layout stays auto (content-sized columns, as before the split); the
    // fixed colgroup applies from `tab` up, and at every width once Show all is open.
    expect(table).toHaveClass("tab:table-fixed");
    expect(table).not.toHaveClass("table-fixed");
    expect(within(table).getAllByRole("row")).toHaveLength(TABLES_SHOWN + 1);
    expect(within(table).getAllByRole("rowheader")[0]).toHaveTextContent("table_0");
    expect(screen.queryByText("table_9")).toBeNull();

    fireEvent.click(showAll);
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    expect(within(tables[0]).getAllByRole("row")).toHaveLength(TABLES_SHOWN + 1);
    expect(within(tables[1]).getAllByRole("row")).toHaveLength(3);
    expect(within(tables[1]).getAllByRole("rowheader")[0]).toHaveTextContent("table_8");
    expect(within(tables[1]).getAllByRole("rowheader")[1]).toHaveTextContent("table_9");
    // Both halves share one fixed layout and colgroup while open so their columns line up at
    // every width, and sit in one plain block (a single grid cell) so no grid gap separates them.
    expect(tables[0]).toHaveClass("table-fixed");
    expect(tables[1]).toHaveClass("table-fixed");
    expect(tables[1].querySelector("colgroup")!.outerHTML).toBe(
      tables[0].querySelector("colgroup")!.outerHTML,
    );
    expect(tables[0].parentElement).toBe(root.parentElement);
    expect(tables[0].parentElement).not.toHaveClass("grid");
    const showFewer = screen.getByRole("button", { name: "Show fewer tables" });
    expect(showFewer).toHaveAttribute("aria-expanded", "true");

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(showFewer);
      expect(showFewer).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      const closedTables = screen.getAllByRole("table");
      expect(closedTables).toHaveLength(1);
      expect(closedTables[0]).toHaveClass("tab:table-fixed");
      expect(closedTables[0]).not.toHaveClass("table-fixed");
      expect(screen.queryByText("table_9")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("renders only one table, with no split or Show all, when every table fits on the first page", () => {
    renderSection(makeClient(), {
      ...STATS,
      db: { ...STATS.db, tables: STATS.db.tables.slice(0, 3) },
    });
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryByText("table_4")).toBeNull();
  });

  it("says when object storage is not used, and when stats are unavailable", () => {
    renderSection(
      makeClient(),
      { db: { sizeBytes: null, tables: [] }, objectStorage: { configured: false } },
      null,
    );
    expect(screen.getByText(/Not used: screenshots are parsed in memory/)).toBeInTheDocument();
    expect(
      screen.getByText("Table breakdown unavailable in this environment."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Where files are kept")).toBeNull();
  });

  it("saves the settings as a form with the toast; Cancel puts the saved values back", async () => {
    const client = renderSection();
    const path = screen.getByDisplayValue("/data/storage");
    fireEvent.change(path, { target: { value: "/srv/pocket" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByDisplayValue("/data/storage")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "S3-compatible" }));
    expect(screen.getByDisplayValue("pocket")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() =>
      expect(client.updateAdminStorageProviders).toHaveBeenCalledWith(
        expect.objectContaining({
          activeProvider: "s3",
          s3Bucket: "pocket",
          folderPath: "/data/storage",
        }),
      ),
    );
    await waitFor(() => expect(toast.current!.done).toHaveBeenCalledWith("Storage settings saved"));
  });

  it("reports a failed save inline", async () => {
    renderSection(
      makeClient({
        updateAdminStorageProviders: vi.fn(async () => Promise.reject(new Error("x"))),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save changes");
  });

  it("keeps the secret editor in a collapsible, instant under reduced motion", () => {
    renderSection();
    fireEvent.click(screen.getByRole("radio", { name: "S3-compatible" }));
    const edit = () => screen.getByRole("button", { name: "Edit API key" });
    expect(edit()).toHaveAttribute("aria-expanded", "false");
    const root = document.getElementById(edit().getAttribute("aria-controls")!)!;
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByPlaceholderText("Paste API key…")).toBeNull();

    fireEvent.click(edit());
    expect(edit()).toHaveAttribute("aria-expanded", "true");
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getByPlaceholderText("Paste API key…")).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(edit());
      expect(edit()).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByPlaceholderText("Paste API key…")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("tests the saved connection", async () => {
    const client = renderSection(
      makeClient({
        testAdminStorageProvider: vi.fn(async () => ({ ok: false, error: "AccessDenied" })),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("AccessDenied")).toBeInTheDocument();
    expect(client.testAdminStorageProvider).toHaveBeenCalled();
  });

  it("Cancel keeps a secret that was just saved", async () => {
    const client = renderSection(
      makeClient({
        setAdminStorageS3Secret: vi.fn(async () => ({
          ...STORAGE,
          s3: { ...STORAGE.s3, secretHint: "••••new1" },
        })),
      }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "S3-compatible" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit API key" }));
    fireEvent.change(screen.getByPlaceholderText("Paste API key…"), { target: { value: "s" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(client.setAdminStorageS3Secret).toHaveBeenCalled());
    expect(await screen.findByText("••••new1")).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("pocket"), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByDisplayValue("/data/storage")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "S3-compatible" }));
    expect(screen.getByText("••••new1")).toBeInTheDocument();
  });

  it("clears the S3 secret only after the confirm", async () => {
    const client = renderSection();
    fireEvent.click(screen.getByRole("radio", { name: "S3-compatible" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit API key" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear key" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Secret access key · ••••9f2e")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear key" }));
    await waitFor(() => expect(client.clearAdminStorageS3Secret).toHaveBeenCalled());
    await waitFor(() => expect(toast.current!.done).toHaveBeenCalledWith("Key cleared"));
  });
});

describe("StorageSection unreadable secret", () => {
  const s3Storage = { ...STORAGE, activeProvider: "s3" as const };

  it("asks for the secret again when the stored one cannot be decrypted", () => {
    renderSection(makeClient(), STATS, { ...s3Storage, secretDecryptFailed: true });
    expect(screen.getByText(/cannot be read with the current encryption key/)).toBeInTheDocument();
  });

  it("shows no such line otherwise", () => {
    renderSection(makeClient(), STATS, s3Storage);
    expect(screen.queryByText(/cannot be read with the current encryption key/)).toBeNull();
  });
});
