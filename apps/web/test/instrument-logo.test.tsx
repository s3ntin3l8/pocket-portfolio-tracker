import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { MARKET_YAHOO_SUFFIX } from "@portfolio/market-data";
import {
  InstrumentLogo,
  MARKET_LOGO_SUFFIX,
  resetFailedLogoCache,
} from "../src/components/instrument-logo";

const ORIGINAL_TOKEN = process.env.NEXT_PUBLIC_LOGODEV_TOKEN;

describe("InstrumentLogo", () => {
  beforeEach(() => {
    resetFailedLogoCache();
    process.env.NEXT_PUBLIC_LOGODEV_TOKEN = "pk_test123";
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_LOGODEV_TOKEN = ORIGINAL_TOKEN;
  });

  it("looks up an IDX equity with the .JK suffix", () => {
    const { container } = render(
      <InstrumentLogo label="BBCA" symbol="BBCA" market="IDX" assetClass="equity" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("ticker/BBCA.JK");
    expect(img?.getAttribute("src")).toContain("token=pk_test123");
  });

  it("draws the logo greyscale in a rounded square (DESIGN.md: logos carry no colour)", () => {
    const { container } = render(
      <InstrumentLogo label="AAPL" symbol="AAPL" market="US" assetClass="equity" />,
    );
    const img = container.querySelector("img")!;
    expect(img.className).toContain("grayscale");
    const tile = img.parentElement!;
    expect(tile.className).toContain("rounded-sm");
    expect(tile.className).not.toContain("rounded-full");
  });

  it("looks up a Xetra equity with the .DE suffix", () => {
    const { container } = render(
      <InstrumentLogo label="SAP" symbol="SAP" market="XETRA" assetClass="equity" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("ticker/SAP.DE");
  });

  it("looks up a US equity with the bare ticker", () => {
    const { container } = render(
      <InstrumentLogo label="AAPL" symbol="AAPL" market="US" assetClass="equity" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("ticker/AAPL?");
  });

  it("looks up crypto via the crypto/ path, ignoring market", () => {
    const { container } = render(
      <InstrumentLogo label="BTC" symbol="BTC" market="CRYPTO" assetClass="crypto" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("crypto/BTC");
  });

  it.each(["gold", "cash", "bond", "mutual_fund", "derivative"])(
    "renders the monogram fallback for %s, never a logo.dev lookup",
    (assetClass) => {
      const { container } = render(
        <InstrumentLogo label="Antam Gold" symbol="ANTM" market="ANTAM" assetClass={assetClass} />,
      );
      expect(container.querySelector("img")).toBeNull();
      expect(container).toHaveTextContent("AG");
    },
  );

  it("falls back to the monogram when the image errors (e.g. logo.dev 404)", () => {
    const { container } = render(
      <InstrumentLogo label="AAPL" symbol="AAPL" market="US" assetClass="equity" />,
    );
    const img = container.querySelector("img")!;
    fireEvent.error(img);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("AA");
  });

  it("remembers a 404 for the session: the second render skips the image request", () => {
    const first = render(
      <InstrumentLogo label="VFV" symbol="VFV" market="US" assetClass="equity" />,
    );
    fireEvent.error(first.container.querySelector("img")!);
    first.unmount();

    // A different row (fresh mount) for the same instrument renders the monogram straight
    // away — no <img> element means no network request.
    const second = render(
      <InstrumentLogo label="VFV" symbol="VFV" market="US" assetClass="equity" />,
    );
    expect(second.container.querySelector("img")).toBeNull();
    expect(second.container).toHaveTextContent("VF");
  });

  it("catches an image that failed before hydration attached onError", () => {
    const spy = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const cur = vi
      .spyOn(HTMLImageElement.prototype, "currentSrc", "get")
      .mockReturnValue("https://img.logo.dev/x");
    const { container } = render(
      <InstrumentLogo label="BYON" symbol="BYON" market="IDX" assetClass="equity" />,
    );
    // jsdom reports naturalWidth 0 for an unloaded image.
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("BY");
    spy.mockRestore();
    cur.mockRestore();
  });

  it("falls back to the monogram when no token is configured", () => {
    delete process.env.NEXT_PUBLIC_LOGODEV_TOKEN;
    const { container } = render(
      <InstrumentLogo label="AAPL" symbol="AAPL" market="US" assetClass="equity" />,
    );
    expect(container.querySelector("img")).toBeNull();
  });

  it("falls back to the monogram when no symbol is available", () => {
    const { container } = render(<InstrumentLogo label="Cash" market="US" assetClass="equity" />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("recovers the logo when a new, resolvable instrument replaces an errored one", () => {
    // Regression test: call sites like the "selected instrument" chip in
    // add-transaction-form.tsx render this component at a stable tree position with no
    // `key`, so switching instruments reuses the same instance (rerender, not a fresh
    // render) rather than remounting it.
    const { container, rerender } = render(
      <InstrumentLogo label="MISS" symbol="MISS" market="US" assetClass="equity" />,
    );
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("MI");

    rerender(<InstrumentLogo label="AAPL" symbol="AAPL" market="US" assetClass="equity" />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("ticker/AAPL?");
  });

  it("keeps the market-suffix map in sync with the server's yahooSuffixForMarket table", () => {
    // Both are hand-maintained copies of the same suffixes (the client one can't import
    // the server-side market-data package into the bundle) — nothing else would catch
    // them drifting apart if a market is added to one but not the other.
    expect(MARKET_LOGO_SUFFIX).toEqual(MARKET_YAHOO_SUFFIX);
  });
});
