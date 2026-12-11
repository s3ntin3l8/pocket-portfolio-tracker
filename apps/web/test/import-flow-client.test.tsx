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

describe("ImportFlowClient and a shared screenshot (?shared=1)", () => {
  it("hands the cached image to the flow and drops only ?shared=, keeping ?add= and the history state", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const del = vi.fn(async () => true);
    // A minimal Cache Storage stand-in.
    globalThis.caches = {
      open: async () => ({ match: async () => ({ blob: async () => blob }), delete: del }),
    } as unknown as CacheStorage;
    window.history.replaceState(
      { backToCloseMarkerId: 7 },
      "",
      "/en/transactions?shared=1&add=import",
    );
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" />);
    await waitFor(() => expect(window.location.search).toBe("?add=import"));
    expect(window.history.state).toMatchObject({ backToCloseMarkerId: 7 });
    expect(del).toHaveBeenCalled();
    await waitFor(() => expect(flowProps.current?.initialFile).toBeInstanceOf(File));
    expect((flowProps.current!.initialFile as File).name).toBe("shared.png");
  });

  it("leaves the URL alone without ?shared=1", async () => {
    window.history.replaceState(null, "", "/en/transactions?add=import");
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" />);
    await Promise.resolve();
    expect(window.location.search).toBe("?add=import");
    expect(flowProps.current?.initialFile).toBeNull();
  });
});

describe("ImportFlowClient's shared prop", () => {
  it("takes the share from the prop when the URL no longer carries it", async () => {
    const blob = new Blob(["jpg"], { type: "image/jpeg" });
    globalThis.caches = {
      open: async () => ({ match: async () => ({ blob: async () => blob }), delete: vi.fn() }),
    } as unknown as CacheStorage;
    window.history.replaceState(null, "", "/en/transactions?add=import");
    render(<ImportFlowClient portfolios={[]} defaultPortfolioId="p1" shared />);
    await waitFor(() => expect(flowProps.current?.initialFile).toBeInstanceOf(File));
    expect((flowProps.current!.initialFile as File).name).toBe("shared.jpeg");
  });
});

describe("ImportFlowClient inside the + overlay", () => {
  it("is the import workspace, with the share and the busy callback", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    globalThis.caches = {
      open: async () => ({ match: async () => ({ blob: async () => blob }), delete: vi.fn() }),
    } as unknown as CacheStorage;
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
    await waitFor(() => expect(workspaceProps.current?.initialFile).toBeInstanceOf(File));
    expect(workspaceProps.current).toMatchObject({ defaultPortfolioId: "p1", onBusyChange });
    expect(flowProps.current).toBeNull();
  });
});
