import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";
import { describe, expect, it } from "vitest";

/**
 * WCAG contrast guard for the semantic text colours in `globals.css`. The tokens are plain hex
 * values, so this parses the `:root` and `.dark` blocks and checks each text colour against the
 * surfaces it is drawn on (card and page background, plus the muted surface for muted text).
 */
const css = readFileSync(resolve(__dirname, "../src/app/globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  // Fail loudly if a selector is renamed rather than slicing from -1.
  expect(start, `${selector} block not found in globals.css`).toBeGreaterThanOrEqual(0);
  const end = css.indexOf("\n}", start);
  const body = css.slice(start, end);
  const tokens: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*([^;]+?)\s*(?:\/\*.*?\*\/)?\s*;/g)) {
    tokens[m[1]] = m[2];
  }
  return tokens;
}

/** Resolve a `var(--x)` alias one or more levels to a literal hex value. */
function hexOf(map: Record<string, string>, token: string): string {
  let value = map[token];
  for (let i = 0; i < 5 && value && value.startsWith("var("); i++) {
    value = map[value.slice(6, -1)];
  }
  expect(value, `--${token} must resolve to a six-digit hex colour`).toMatch(/^#[0-9a-fA-F]{6}$/);
  return value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function over(fg: string, bg: string, alpha: number): string {
  const ch = (h: string, k: number) => parseInt(h.slice(k, k + 2), 16);
  const mixed = [1, 3, 5].map((k) => Math.round(alpha * ch(fg, k) + (1 - alpha) * ch(bg, k)));
  return `#${mixed.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

const lightTokens = block(":root");
const darkOverrides = block(".dark");
const light = lightTokens;
const dark = { ...lightTokens, ...darkOverrides };

const TEXT = [
  "success",
  "destructive",
  "warning",
  "gold-fg",
  "info",
  "warn-soft",
  "muted-foreground",
  "orange",
  "foreground",
] as const;

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme text contrast", (_name, t) => {
  for (const token of TEXT) {
    for (const surface of ["card", "background"] as const) {
      it(`${token} on ${surface} is at least 4.5:1`, () => {
        expect(contrast(hexOf(t, token), hexOf(t, surface))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it("muted-foreground on the muted surface is at least 4.5:1", () => {
    expect(contrast(hexOf(t, "muted-foreground"), hexOf(t, "muted"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark theme overrides", () => {
  it("defines every text token itself, so a deleted override cannot fall back to light values", () => {
    for (const token of TEXT) expect(darkOverrides, token).toHaveProperty(token);
  });
});

const FILES = (list: string[]) =>
  list.map((file) => [file, readFileSync(resolve(__dirname, "..", file), "utf8")] as const);

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme primary and tints", (_name, t) => {
  const surfaces = ["card", "background", "secondary", "muted"] as const;

  // Primary text (links, active nav) is never drawn on the secondary surface, where the light
  // green only clears 4.5:1 by a hair.
  for (const surface of ["card", "background", "muted"] as const) {
    it(`primary text on ${surface} is at least 4.5:1`, () => {
      expect(contrast(hexOf(t, "primary"), hexOf(t, surface))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("the primary foreground on the primary fill is at least 4.5:1", () => {
    expect(contrast(hexOf(t, "primary-foreground"), hexOf(t, "primary"))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("the warning foreground on the gold chip fill is at least 4.5:1", () => {
    expect(contrast(hexOf(t, "warning-foreground"), hexOf(t, "gold-fg"))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("the destructive foreground on the destructive button fill, rest and hovered (/95), is at least 4.5:1", () => {
    const fill = hexOf(t, "destructive-fill");
    const fg = hexOf(t, "destructive-foreground");
    expect(contrast(fg, fill)).toBeGreaterThanOrEqual(4.5);
    for (const surface of surfaces) {
      expect(contrast(fg, over(fill, hexOf(t, surface), 0.95)), surface).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  // Badge and chip tints are 10% of the colour over the surface; the text colour is the
  // stronger token so it clears 4.5:1 on its own tint.
  const TINTS = [
    ["success", "success-strong"],
    ["destructive", "destructive-strong"],
    ["warning", "warn-strong"],
    ["primary", "primary-strong"],
  ] as const;
  for (const [fill, text] of TINTS) {
    for (const surface of surfaces) {
      it(`${text} on its 10% ${fill} tint over ${surface} is at least 4.5:1`, () => {
        const tint = over(hexOf(t, fill), hexOf(t, surface), 0.1);
        expect(contrast(hexOf(t, text), tint)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe("light theme primary button hover", () => {
  it("white on the deeper hover fill is at least 4.5:1", () => {
    expect(
      contrast(hexOf(light, "primary-foreground"), hexOf(light, "primary-deep")),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark theme primary button hover", () => {
  it("the near-black foreground on the /90 hovered fill is at least 4.5:1 over the card", () => {
    const hovered = over(hexOf(dark, "primary"), hexOf(dark, "card"), 0.9);
    expect(contrast(hexOf(dark, "primary-foreground"), hovered)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("solid fill classes in source", () => {
  it("every destructive button uses the dedicated fill with a /95 hover", () => {
    for (const [file, src] of FILES(["src/components/ui/button.tsx"])) {
      expect(src, file).toContain("bg-destructive-fill");
      expect(src, file).toContain("hover:bg-destructive-fill/95");
    }
    // The delete confirmations take that fill from the shared variant, never a local override.
    for (const [file, src] of FILES([
      "src/components/portfolio-form-dialog.tsx",
      "src/components/portfolio-edit-form.tsx",
      "src/components/holder-edit-form.tsx",
    ])) {
      expect(src, file).toContain('variant="destructive"');
      expect(src, file).not.toMatch(/className="[^"]*bg-destructive-fill/);
    }
  });

  it("the needs-review badges pair their fills with foreground tokens, not hard-coded white", () => {
    // One badge (`AnomalyBadge`) serves the top bar and the bottom bar.
    for (const [file, code] of FILES(["src/components/frame-nav.tsx"])) {
      expect(code, file).toContain("bg-destructive-fill text-destructive-foreground");
      expect(code, file).toContain("bg-gold-fg text-warning-foreground");
      expect(code, file).not.toContain("text-white");
    }
  });

  it("tinted backgrounds (/10, /15) never carry the plain text token, only its -strong tier", () => {
    const tint = /(?<![\w:-])bg-(success|destructive|warning|primary|gold-fg)\/(?:10|15)\b/;
    const literals = /"[^"\n]*"|`[^`\n]*`/g;
    const files = readdirSync(resolve(__dirname, "../src"), {
      recursive: true,
      encoding: "utf8",
    }).filter((f) => /\.tsx?$/.test(f));
    const offenders: string[] = [];
    for (const f of files) {
      const code = readFileSync(resolve(__dirname, "../src", f), "utf8");
      for (const lit of code.match(literals) ?? []) {
        const m = tint.exec(lit);
        if (m && new RegExp(`(?<![\\w:-])text-${m[1]}(?![\\w-])`).test(lit))
          offenders.push(`${f}: ${lit}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // A logo mark on `bg-brand` is exempt from WCAG 1.4.3 (logotype), so `bg-brand` is
  // deliberately not part of this scan.
  it("no component pairs a brand fill with hard-coded white text", () => {
    const glob = [
      ...readdirSync(resolve(__dirname, "../src/components"), {
        recursive: true,
        encoding: "utf8",
      }),
    ].filter((f) => f.endsWith(".tsx"));
    for (const f of glob) {
      const src = readFileSync(resolve(__dirname, "../src/components", f), "utf8");
      expect(src, f).not.toMatch(/bg-primary[^"`']*text-white/);
      expect(src, f).not.toMatch(/bg-gold-fg[^"`']*text-white/);
    }
  });
});

/**
 * Holdings map shades (DESIGN.md "Holdings map", "The Basis Rule"): every `bg-heat-*` utility
 * pairs its fill with a text token, and that text is at least 4.5:1 on the fill in both themes
 * (tile text is body small, so the normal-text bar). The hatched `unmeasured` fill is measured
 * against both its ground (the raised surface) and its stripe.
 */
const SHADES = [
  ["gain-1", "heat-gain-1", "heat-on-gain-1"],
  ["gain-2", "heat-gain-2", "heat-on-gain-2"],
  ["gain-3", "heat-gain-3", "heat-on-gain-3"],
  ["gain-4", "heat-gain-4", "heat-on-gain-4"],
  ["gain-5", "heat-gain-5", "heat-on-gain-5"],
  ["loss-1", "heat-loss-1", "heat-on-loss-1"],
  ["loss-2", "heat-loss-2", "heat-on-loss-2"],
  ["loss-3", "heat-loss-3", "heat-on-loss-3"],
  ["cash", "heat-cash", "heat-on-cash"],
  ["flat", "heat-cash", "heat-on-cash"],
] as const;

/** The declarations inside `@utility <name> { … }`. */
function utility(name: string): string {
  const start = css.indexOf(`@utility ${name} {`);
  expect(start, `@utility ${name} not found in globals.css`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("\n}", start));
}

/** An `rgba(r, g, b, a)` token as a hex colour and its alpha. */
function rgbaOf(map: Record<string, string>, token: string): { hex: string; alpha: number } {
  const m = map[token]?.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  expect(m, `--${token} must be an rgba() colour`).not.toBeNull();
  const hex = `#${[m![1], m![2], m![3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return { hex, alpha: Number(m![4]) };
}

describe("holdings map shade utilities", () => {
  for (const [shade, fill, text] of SHADES) {
    it(`bg-heat-${shade} sets --${fill} and --${text}`, () => {
      const body = utility(`bg-heat-${shade}`);
      expect(body).toContain(`background-color: var(--${fill});`);
      expect(body).toContain(`color: var(--${text});`);
    });
  }

  it("compiles each bg-heat-* class to exactly one rule (no theme colour of the same name)", async () => {
    const compiler = await compile(css, { base: resolve(__dirname, ".."), onDependency() {} });
    const classes = [...SHADES.map(([shade]) => `bg-heat-${shade}`), "bg-heat-unmeasured"];
    const out = compiler.build(classes);
    for (const cls of classes) {
      const rules = out.match(new RegExp(`\\.${cls}\\s*\\{`, "g")) ?? [];
      expect(rules, cls).toHaveLength(1);
    }
    expect(css).not.toMatch(/--color-heat-[a-z0-9-]+\s*:/);
  });

  it("bg-heat-unmeasured is the ink hatch over the raised surface with ink text", () => {
    const body = utility("bg-heat-unmeasured");
    expect(body).toContain("var(--heat-hatch)");
    expect(body).toContain("var(--muted)");
    expect(body).toContain("color: var(--foreground);");
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme map shade text contrast", (_name, t) => {
  for (const [shade, fill, text] of SHADES) {
    it(`text on ${shade} is at least 4.5:1`, () => {
      expect(contrast(hexOf(t, text), hexOf(t, fill))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("text on the unmeasured hatch is at least 4.5:1 on its ground and on its stripe", () => {
    const ground = hexOf(t, "muted");
    const { hex, alpha } = rgbaOf(t, "heat-hatch");
    const ink = hexOf(t, "foreground");
    expect(contrast(ink, ground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, over(hex, ground, alpha))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("map shade text tokens", () => {
  it("are aliases of ink or ground, never new colours", () => {
    for (const map of [lightTokens, darkOverrides]) {
      for (const [token, value] of Object.entries(map)) {
        if (token.startsWith("heat-on-")) {
          expect(["var(--foreground)", "var(--background)"], token).toContain(value);
        }
      }
    }
  });

  it("are all restated in .dark, so a dark subtree never inherits the light alias", () => {
    const light = Object.keys(lightTokens).filter((k) => k.startsWith("heat-on-"));
    expect(light.length).toBe(SHADES.length - 1); // flat shares cash's token
    for (const token of light) expect(darkOverrides, token).toHaveProperty(token);
  });

  it("follow DESIGN.md: dark tile text is dark on gain steps 4 and 5 only", () => {
    const darkText = SHADES.filter(([, , text]) => hexOf(dark, text) === hexOf(dark, "background"));
    expect(darkText.map(([shade]) => shade)).toEqual(["gain-4", "gain-5"]);
    for (const [, , text] of SHADES) expect(hexOf(light, text)).toBe(hexOf(light, "foreground"));
  });
});
