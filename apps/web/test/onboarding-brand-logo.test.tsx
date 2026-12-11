import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { BrandLogo } from "../src/components/onboarding/brand-logo";

describe("BrandLogo", () => {
  it("prints the frame's spaced uppercase wordmark, with no mark", () => {
    const { getByText, container } = render(<BrandLogo />);
    const word = getByText("Pocket");
    expect(word.className).toContain("uppercase");
    expect(word.className).toContain("tracking-[0.22em]");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("uses the frame's phone size when small", () => {
    const { getByText } = render(<BrandLogo size="sm" className="text-foreground" />);
    const word = getByText("Pocket");
    expect(word.className).toContain("tracking-[0.14em]");
    expect(word.className).toContain("text-foreground");
  });
});
