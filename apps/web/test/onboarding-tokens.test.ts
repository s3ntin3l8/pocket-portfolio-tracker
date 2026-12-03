import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { choiceCardClass } from "../src/components/onboarding/choice-card";

const ROOT = join(__dirname, "../src/components/onboarding");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sources(p) : [p];
  });
}

describe("onboarding sits on the design system", () => {
  const files = sources(ROOT);

  it("has no CSS module", () => {
    expect(files.filter((f) => f.endsWith(".css"))).toEqual([]);
  });

  it("has no hex / rgba colour literals or inline styles in its components", () => {
    const offenders = files
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /#[0-9a-fA-F]{3,8}\b|rgba?\(|style=\{\{/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("the brand surfaces are flat and neutral (DESIGN.md)", () => {
  // Onboarding's brand panel and mobile intro, and the landing hero: no glows, gradients,
  // ambient motion, blurred glass, floating shadows, inline styles or literal colours.
  const files = [
    ...sources(ROOT).filter((f) => /\.tsx?$/.test(f)),
    join(__dirname, "../src/components/landing.tsx"),
  ];
  const banned =
    /bg-glow|radial-gradient|linear-gradient|animate-(drift|sway|floaty)|\bblur-|backdrop-blur|shadow-float|#(?:[0-9a-fA-F]{3}){1,2}\b|rgba?\(|style=\{\{/;

  it.each(files.map((f) => [f.split("/src/")[1], f]))("%s", (_name, file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(banned);
  });
});

describe("choiceCardClass", () => {
  it("highlights the selected card with the primary border", () => {
    expect(choiceCardClass(true)).toContain("border-primary");
    expect(choiceCardClass(true)).not.toContain("border-border");
  });

  it("uses the neutral border when unselected", () => {
    expect(choiceCardClass(false)).toContain("border-border");
    expect(choiceCardClass(false)).not.toContain("border-primary");
  });
});
