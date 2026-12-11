import { describe, it, expect, vi, afterEach } from "vitest";
import { render, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/use-import-client", () => ({ useImportClient: () => ({}) }));
vi.mock("@/components/import-tasks-provider", () => ({ useImportTasks: () => ({ run: vi.fn() }) }));
const flowProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock("@/components/import-flow", () => ({
  ImportFlow: (props: Record<string, unknown>) => {
    flowProps.current = props;
    return null;
  },
}));

const workspaceProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock("@/components/import-flow/import-workspace", () => ({
  ImportWorkspace: (props: Record<string, unknown>) => {
    workspaceProps.current = props;
    return null;
  },
}));

import { ImportFlowClient } from "@/components/import-flow-client";
import { AddShellProvider } from "@/components/add-flow/slots";

afterEach(() => {
  // @ts-expect-error -- jsdom has no Cache Storage; the tests install one.
  delete globalThis.caches;
});

interface MockCacheEntry {
  blob: Blob;
  headers?: Headers;
}

function installCache(entries: Record<string, MockCacheEntry>) {
  const del = vi.fn(async () => true);
  const requests = Object.keys(entries).map((key) => new Request(`https://example.com${key}`));
  globalThis.caches = {
    open: async () => ({
      keys: async () => requests,
      match: async (req: Request | string) => {
        const key = typeof req === "string" ? req : new URL(req.url).pathname;
        const entry = entries[key];
        if (!entry) return undefined;
        return {
          blob: async () => entry.blob,
          headers: entry.headers ?? new Headers({ "content-type": entry.blob.type }),
        };
      },
      delete: del,
    }),
  } as unknown as CacheStorage;
  return { del, requests };
}

describe("ImportFlowClient and shared files (?shared=1)", () => {
  it("hands a cached image without x-filename to the flow as shared.png and drops only ?shared=", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const { del } = installCache({ "/shared-image": { blob } });
    window.history.replaceState(
      { backToCloseMarkerId: 7 },
      "",
      "/en/transactions?shared=1&add=import",
    );
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" />);
    await waitFor(() => expect(window.location.search).toBe("?add=import"));
    expect(window.history.state).toMatchObject({ backToCloseMarkerId: 7 });
    expect(del).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(flowProps.current?.initialFiles).toHaveLength(1));
    const files = flowProps.current!.initialFiles as File[];
    expect(files[0]).toBeInstanceOf(File);
    expect(files[0].name).toBe("shared.png");
  });

  it("hands multiple stashed entries (CSV + PDF) with their original names, clears the cache, and drops only ?shared=", async () => {
    const csvBlob = new Blob(["date,amount\n"], { type: "text/comma-separated-values" });
    const pdfBlob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    const { del, requests } = installCache({
      "/shared-file/0": {
        blob: csvBlob,
        headers: new Headers({
          "content-type": "text/comma-separated-values",
          "x-filename": encodeURIComponent("Transactions.csv"),
        }),
      },
      "/shared-file/1": {
        blob: pdfBlob,
        headers: new Headers({
          "content-type": "application/pdf",
          "x-filename": encodeURIComponent("Statement.pdf"),
        }),
      },
    });
    window.history.replaceState(
      { backToCloseMarkerId: 9 },
      "",
      "/en/transactions?shared=1&add=import",
    );
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" />);
    await waitFor(() => expect(window.location.search).toBe("?add=import"));
    expect(window.history.state).toMatchObject({ backToCloseMarkerId: 9 });
    expect(del).toHaveBeenCalledTimes(2);
    expect(del).toHaveBeenCalledWith(requests[0]);
    expect(del).toHaveBeenCalledWith(requests[1]);
    await waitFor(() => expect(flowProps.current?.initialFiles).toHaveLength(2));
    const files = flowProps.current!.initialFiles as File[];
    expect(files[0].name).toBe("Transactions.csv");
    expect(files[0].type).toBe("text/comma-separated-values");
    expect(files[1].name).toBe("Statement.pdf");
    expect(files[1].type).toBe("application/pdf");
  });

  it("leaves the URL alone without ?shared=1", async () => {
    window.history.replaceState(null, "", "/en/transactions?add=import");
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" />);
    await Promise.resolve();
    expect(window.location.search).toBe("?add=import");
    expect(flowProps.current?.initialFiles).toEqual([]);
  });
});

describe("ImportFlowClient's shared prop", () => {
  it("takes the share from the prop when the URL no longer carries it", async () => {
    const blob = new Blob(["jpg"], { type: "image/jpeg" });
    installCache({ "/shared-file/0": { blob } });
    window.history.replaceState(null, "", "/en/transactions?add=import");
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" shared />);
    await waitFor(() => expect(flowProps.current?.initialFiles).toHaveLength(1));
    expect((flowProps.current!.initialFiles as File[])[0].name).toBe("shared.jpeg");
  });
});

describe("ImportFlowClient inside the + overlay", () => {
  it("is the import workspace, with the share and the busy callback", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    installCache({ "/shared-file/0": { blob } });
    window.history.replaceState(null, "", "/en/transactions?add=import");
    flowProps.current = null;
    const onBusyChange = vi.fn();
    render(
      <AddShellProvider
        value={{
          flow: "import",
          switchFlow: vi.fn(),
          close: vi.fn(),
          sideEl: null,
          footerEl: null,
          lineEl: null,
          registerSide: () => () => undefined,
        }}
      >
        <ImportFlowClient
          portfolios={[]}
          defaultPortfolioId="p1"
          shared
          onBusyChange={onBusyChange}
        />
      </AddShellProvider>,
    );
    await waitFor(() => expect(workspaceProps.current?.initialFiles).toHaveLength(1));
    expect(workspaceProps.current).toMatchObject({ defaultPortfolioId: "p1", onBusyChange });
    expect(flowProps.current).toBeNull();
  });
});
