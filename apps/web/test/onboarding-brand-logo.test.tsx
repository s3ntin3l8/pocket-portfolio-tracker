import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { BrandLogo } from "../src/components/onboarding/brand-logo";

describe("BrandLogo", () => {
  const tile = (container: HTMLElement) => container.querySelector("svg")!.parentElement!;

  it("draws the fixed light ink mark on the always-dark brand surfaces by default", () => {
    const { container } = render(<BrandLogo />);
    expect(tile(container).className).toContain("bg-mint");
    expect(tile(container).className).toContain("text-mint-foreground");
  });

  it("follows the theme's ink on a themed surface", () => {
    const { container } = render(<BrandLogo size="sm" tone="theme" />);
    expect(tile(container).className).toContain("bg-primary");
    expect(tile(container).className).toContain("text-primary-foreground");
    expect(tile(container).className).toContain("rounded-sm");
  });

  it("prints the wordmark", () => {
    const { getByText } = render(<BrandLogo />);
    expect(getByText("Pocket")).toBeTruthy();
  });
});
