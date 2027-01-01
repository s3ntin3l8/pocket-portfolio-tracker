import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
const uiDir = path.resolve(__dirname, "../src/components/ui");

// Tailwind ships these; anything else must be a `--animate-*` token in globals.css. The
// tooltip once used `animate-in fade-in-0 zoom-in-95` (tw-animate-css classes, not installed),
// which silently produced no animation at all.
const BUILTIN = new Set(["spin", "ping", "pulse", "bounce", "none"]);

describe("ui primitive animation classes", () => {
  const used = new Map<string, string[]>();
  for (const file of readdirSync(uiDir).filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(path.join(uiDir, file), "utf8");
    for (const [, name] of src.matchAll(/(?<![\w-])animate-([a-z][a-z0-9-]*)/g)) {
      used.set(name!, [...(used.get(name!) ?? []), file]);
    }
  }

  it("finds the overlay animation classes", () => {
    expect([...used.keys()]).toEqual(expect.arrayContaining(["pop-in", "pop-out", "overlay-in"]));
  });

  it.each([...used.entries()].filter(([name]) => !BUILTIN.has(name)))(
    "animate-%s resolves to a --animate token",
    (name, files) => {
      expect(css, `used in ${files.join(", ")}`).toMatch(new RegExp(`--animate-${name}:`));
    },
  );
});

describe("reduced motion", () => {
  // The override only reaches a utility whose token lives in a plain `@theme` block: in
  // `@theme inline` the value is baked into the utility and a `:root` override is a no-op.
  const plain = [...css.matchAll(/@theme \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  const declared = [...plain.matchAll(/--animate-([\w-]+)\s*:/g)].map((m) => m[1]!);

  it("finds the motion tokens in the plain @theme blocks", () => {
    expect(declared).toEqual(expect.arrayContaining(["shimmer", "fade-in", "overlay-in"]));
  });

  it.each(declared)("zeroes --animate-%s inside a prefers-reduced-motion block", (t) => {
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)];
    const reduced = blocks.map((m) => m[1]).join("\n");
    expect(reduced).toMatch(new RegExp(`--animate-${t}:\\s*none`));
  });

  it("declares no --animate-* token in an @theme inline block", () => {
    const inline = [...css.matchAll(/@theme inline \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    expect(inline.length).toBeGreaterThan(0);
    for (const block of inline) {
      expect(block).not.toMatch(/--animate-[\w-]+\s*:/);
    }
  });
});

describe("segmented switch slide", () => {
  it("declares the token in a plain @theme block and zeroes it for reduced motion", () => {
    const plain = [...css.matchAll(/@theme \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)]
      .map((m) => m[1])
      .join("\n");
    expect(plain).toMatch(/--transition-segment-slide:\s*transform /);
    expect(reduced).toMatch(/--transition-segment-slide:\s*none/);
  });
});

describe("collapsible height transition", () => {
  it("declares the token in a plain @theme block and zeroes it for reduced motion", () => {
    const plain = [...css.matchAll(/@theme \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)]
      .map((m) => m[1])
      .join("\n");
    expect(plain).toMatch(/--transition-collapsible:\s*height /);
    expect(plain).toMatch(/--transition-collapsible:[^;]*content-visibility /);
    expect(plain).toMatch(/--transition-collapsible:[^;]*allow-discrete/);
    expect(reduced).toMatch(/--transition-collapsible:\s*none/);
  });

  it("shares the height recipe between <details> and the Collapsible wrapper", () => {
    expect(css).toMatch(/interpolate-size:\s*allow-keywords/);
    expect(css).toMatch(/details\.collapsible::details-content/);
    expect(css).toMatch(/\[data-collapsible-panel\]/);
    expect(css).toMatch(
      /@supports selector\(::details-content\) and \(interpolate-size: allow-keywords\)/,
    );
  });
});
