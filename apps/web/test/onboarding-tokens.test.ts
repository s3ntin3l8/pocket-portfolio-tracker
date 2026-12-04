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
  it("outlines the selected card in ink on the raised surface (no accent colour)", () => {
    expect(choiceCardClass(true)).toContain("shadow-[inset_0_0_0_2px_var(--foreground)]");
    expect(choiceCardClass(true)).toContain("bg-muted");
    expect(choiceCardClass(true)).not.toMatch(/primary|success/);
  });

  it("uses the inset line-strong outline when unselected, never a border", () => {
    expect(choiceCardClass(false)).toContain("shadow-[inset_0_0_0_1px_var(--line-strong)]");
    expect(choiceCardClass(false)).not.toMatch(/\bborder\b/);
  });
});

describe("onboarding carries no accent colour (DESIGN.md Two Jobs Rule)", () => {
  it.each(
    sources(ROOT)
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => [f.split("/src/")[1], f]),
  )("%s", (_name, file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(
      /text-(success|primary)\b|bg-primary\b|border-primary|bg-success/,
    );
  });
});
