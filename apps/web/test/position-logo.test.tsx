import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PositionLogo } from "../src/components/position-logo";
import { resetFailedLogoCache } from "../src/components/instrument-logo";
import { shadeFor } from "../src/lib/holdings-map/shade";

const ORIGINAL_TOKEN = process.env.NEXT_PUBLIC_LOGODEV_TOKEN;

describe("PositionLogo", () => {
  beforeEach(() => {
    resetFailedLogoCache();
    process.env.NEXT_PUBLIC_LOGODEV_TOKEN = "pk_test123";
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_LOGODEV_TOKEN = ORIGINAL_TOKEN;
  });

  it("wraps the logo in a greyscale rounded square, hidden from assistive tech", () => {
    const { container } = render(
      <PositionLogo label="SAP" symbol="SAP" market="XETRA" assetClass="equity" />,
    );
    const root = container.firstElementChild!;
    expect(root.className).toContain("rounded-sm");
    expect(root.className).toContain("[&_img]:grayscale");
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.querySelector("img")?.getAttribute("src")).toContain("ticker/SAP.DE");
    expect(root.querySelector('[data-testid="heat-tab"]')).toBeNull();
  });

  it("draws the shade as a tab on the left edge", () => {
    const shade = shadeFor({ unrealizedPnLDisplay: "30", costBasisDisplay: "100" }, "cost");
    const { container } = render(
      <PositionLogo label="SAP" symbol="SAP" market="XETRA" assetClass="equity" shade={shade} />,
    );
    const root = container.firstElementChild!;
    expect(root.getAttribute("data-shade")).toBe("gain-5");
    const tab = root.querySelector('[data-testid="heat-tab"]')!;
    expect(tab.className).toContain("bg-heat-gain-5");
    expect(tab.className).toContain("left-0");
  });

  it("hatches the tab for a position without a measured gain", () => {
    const { container } = render(
      <PositionLogo
        label="Bond"
        assetClass="bond"
        shade={shadeFor({ valuedAtCost: true }, "cost")}
      />,
    );
    expect(container.querySelector('[data-testid="heat-tab"]')!.className).toContain(
      "bg-heat-unmeasured",
    );
  });

  it("keeps the monogram fallback", () => {
    const { container } = render(<PositionLogo label="Gold Antam" assetClass="gold" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("GA");
  });
});
