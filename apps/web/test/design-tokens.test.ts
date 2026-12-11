import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cn } from "../src/lib/utils";
import { buttonVariants } from "../src/components/ui/button";
import { SEGMENTED, SEGMENT_ITEM } from "../src/components/ui/toggle-group";
import { CHIP_BASE, CHIP_INACTIVE } from "../src/components/ui/table";
import { softTintFor, tintFor } from "../src/lib/brokerages";

/**
 * `globals.css` takes its colours from DESIGN.md's frontmatter (the source of every value, per
 * theme). This pins the two together, so a token edited on one side only fails here, and guards
 * the colour rules DESIGN.md names: no cyan, magenta or violet; gain/loss text separate from the
 * map shades; control outlines at least 3:1.
 */
const css = readFileSync(resolve(__dirname, "../src/app/globals.css"), "utf8");
const design = readFileSync(resolve(__dirname, "../../../DESIGN.md"), "utf8");

/**
 * Every top-level `selector { … }` block in the file, merged in source order (the brand panel
 * has its own second `:root` / `.dark`). Indented blocks inside `@media` (reduced-motion
 * overrides) are not theme tokens and are skipped.
 */
function block(selector: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  let found = 0;
  for (const head of css.matchAll(new RegExp(`^${selector.replace(".", "\\.")} \\{$`, "gm"))) {
    found++;
    const body = css.slice(head.index, css.indexOf("\n}", head.index));
    for (const m of body.matchAll(/--([a-z0-9-]+):\s*([^;]+?)\s*(?:\/\*.*?\*\/)?\s*;/g)) {
      tokens[m[1]!] = m[2]!;
    }
  }
  expect(found, `${selector} block not found in globals.css`).toBeGreaterThan(0);
  return tokens;
}

/** Follow `var(--x)` aliases to the literal value. */
function resolveVar(map: Record<string, string>, value: string): string {
  for (let i = 0; i < 6 && /^var\(--[a-z0-9-]+\)$/.test(value); i++) {
    value = map[value.slice(6, -1)] ?? value;
  }
  return value;
}

const frontmatter = design.slice(0, design.indexOf("\n---", 4));
const designColors: Record<string, string> = Object.fromEntries(
  [...frontmatter.matchAll(/^ {2}([a-z0-9-]+): "(#[0-9A-Fa-f]{6}|rgba\([^)]+\))"$/gm)].map(
    ([, name, value]) => [name!, value!],
  ),
);

const norm = (v: string) => v.replace(/\s+/g, "").toLowerCase();
/** `0.45` and `.45` are the same alpha. */
const alpha = (v: string) => norm(v).replace(/,0\./g, ",.");

const light = block(":root");
const dark = { ...light, ...block(".dark") };

/** globals.css token → DESIGN.md colour name (without the `-dark` / `-light` suffix). */
const MAP: Record<string, string> = {
  background: "ground",
  card: "surface",
  muted: "surface-raised",
  secondary: "surface-raised",
  "card-2": "surface-raised",
  foreground: "ink",
  primary: "ink",
  "muted-foreground": "muted",
  success: "gain-text",
  destructive: "loss-text",
  line: "line",
  "line-strong": "line-strong",
  ...Object.fromEntries(
    [
      "heat-gain-1",
      "heat-gain-2",
      "heat-gain-3",
      "heat-gain-4",
      "heat-gain-5",
      "heat-loss-1",
      "heat-loss-2",
      "heat-loss-3",
      "heat-cash",
      "heat-hatch",
      "code-yellow",
      "code-blue",
      "code-red",
      "code-green",
      "code-orange",
      "code-grey",
    ].map((n) => [n, n]),
  ),
};

describe("DESIGN.md frontmatter", () => {
  it("is parsed (both themes of every mapped colour exist)", () => {
    for (const name of new Set(Object.values(MAP))) {
      expect(designColors, `${name}-dark`).toHaveProperty(`${name}-dark`);
      expect(designColors, `${name}-light`).toHaveProperty(`${name}-light`);
    }
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme tokens match DESIGN.md", (theme, tokens) => {
  for (const [token, name] of Object.entries(MAP)) {
    it(`--${token} is ${name}-${theme}`, () => {
      const value = resolveVar(tokens, tokens[token] ?? "");
      expect(alpha(value)).toBe(alpha(designColors[`${name}-${theme}`]!));
    });
  }

  it("the primary button is ink with the opposite neutral on it", () => {
    const onInk = theme === "dark" ? "ground-dark" : "surface-light";
    expect(norm(tokens["primary-foreground"]!)).toBe(norm(designColors[onInk]!));
  });
});

function hsl(hex: string): { h: number; s: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return { h: h < 0 ? h + 360 : h, s };
}

/** Cyan/teal 160–200°, violet/magenta/rose 245–340°; greys (low saturation) are fine. */
const isTell = ({ h, s }: { h: number; s: number }) =>
  s > 0.2 && ((h >= 160 && h <= 200) || (h >= 245 && h <= 340));

describe("The No Tell Rule", () => {
  it("globals.css holds no cyan, magenta or violet colour", () => {
    const offenders = [...css.matchAll(/#[0-9a-fA-F]{6}\b/g)]
      .map(([hex]) => hex)
      .filter((hex) => isTell(hsl(hex)));
    expect(offenders).toEqual([]);
  });

  // A colour built in TS (a hashed `hsl(${hue} …)`, a literal rgb/hsl/hex) bypasses the CSS scan
  // above, which is how the hash-hued monograms survived the token change.
  it("no module under src/lib generates or hard-codes a cyan, magenta or violet colour", () => {
    const dir = resolve(__dirname, "../src/lib");
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    const offenders: string[] = [];
    for (const f of files) {
      const code = readFileSync(resolve(dir, f), "utf8");
      for (const [hex] of code.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        if (isTell(hsl(hex))) offenders.push(`${f}: ${hex}`);
      }
      for (const [fn, args] of code.matchAll(/\b(?:hsla?|rgba?)\(([^)]*)\)/g)) {
        // A computed channel can land on any hue: not allowed at all.
        if (args!.includes("${")) {
          offenders.push(`${f}: ${fn}`);
          continue;
        }
        const n = args!.match(/[\d.]+/g)?.map(Number) ?? [];
        if (n.length < 3) continue; // prose such as "rgba(...)"
        const hex = fn.startsWith("hsl")
          ? null
          : `#${n
              .slice(0, 3)
              .map((c) => Math.round(c).toString(16).padStart(2, "0"))
              .join("")}`;
        const tone = hex ? hsl(hex) : { h: n[0]!, s: n[1]! / 100 };
        if (isTell(tone)) offenders.push(`${f}: ${fn}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  const NAMES = ["Trade Republic", "Bibit", "IBKR", "Stockbit", "VWCE", "SBR015T2", "a", "Zz", ""];
  /** Every `var(--x)` the colour string reads, resolved per theme, must be a grey. */
  function neutralIn(theme: Record<string, string>, color: string): boolean {
    const vars = [...color.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!.slice(2));
    if (vars.length === 0) return false; // a literal colour is not a theme token
    return vars.every((v) => {
      const value = resolveVar(theme, `var(--${v})`);
      // HSL saturation overstates near-whites (the warm raised #edede8 is 0.12): 0.2, as isTell.
      return /^#[0-9a-f]{6}$/.test(value) && hsl(value).s <= 0.2;
    });
  }

  it.each([
    ["light", light],
    ["dark", dark],
  ] as const)("%s: tintFor and softTintFor return only neutral theme tones", (_t, theme) => {
    for (const name of NAMES) {
      expect(neutralIn(theme, tintFor(name)), `tintFor(${name})`).toBe(true);
      const soft = softTintFor(name);
      expect(neutralIn(theme, soft.bg), `softTintFor(${name}).bg`).toBe(true);
      expect(neutralIn(theme, soft.fg), `softTintFor(${name}).fg`).toBe(true);
    }
  });
});

describe("gain and loss text stay distinct from the map shades", () => {
  it.each([
    ["light", light],
    ["dark", dark],
  ] as const)("%s: text tokens are their own literals, not aliases of a shade", (_t, tokens) => {
    for (const token of ["success", "destructive"]) {
      expect(tokens[token], token).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("the light gain/loss text differs from every light map shade", () => {
    const shades = Object.keys(light)
      .filter((k) => k.startsWith("heat-"))
      .map((k) => light[k]);
    expect(shades).not.toContain(light["success"]);
    expect(shades).not.toContain(light["destructive"]);
  });
});

function lum(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** Composite an `rgba(r, g, b, a)` line over a hex surface. */
function composite(rgba: string, bg: string): string {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  const ch = (k: number) => parseInt(bg.slice(k, k + 2), 16);
  return `#${[r, g, b]
    .map((c, i) => Math.round(a * c + (1 - a) * ch(1 + i * 2)))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")}`;
}

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme control outline", (_t, tokens) => {
  for (const surface of ["background", "card", "muted"] as const) {
    it(`line-strong is at least 3:1 on ${surface}`, () => {
      const bg = tokens[surface]!;
      expect(ratio(composite(tokens["line-strong"]!, bg), bg)).toBeGreaterThanOrEqual(3);
    });
  }
});

describe("shared controls", () => {
  it("every button size is a pill at least the 44px hit height", () => {
    for (const size of ["default", "sm", "lg", "icon"] as const) {
      const classes = buttonVariants({ size });
      expect(classes).toContain("rounded-pill");
      expect(classes).toMatch(/\b(min-h-hit|size-hit)\b/);
    }
  });

  it("buttons carry the label style and the ink focus outline", () => {
    const classes = buttonVariants({});
    for (const c of [
      "uppercase",
      "tracking-label",
      "focus-visible:outline-2",
      "focus-visible:outline-offset-2",
      "focus-visible:outline-ring",
    ])
      expect(classes).toContain(c);
  });

  it("the outline button draws an inset line-strong ring, not a border", () => {
    const classes = buttonVariants({ variant: "outline" });
    expect(classes).toContain("shadow-[inset_0_0_0_1px_var(--line-strong)]");
    expect(classes).not.toMatch(/(?<![\w-])border(?![\w-])/);
  });

  it("segmented switches and chips are 44px pills", () => {
    for (const c of [SEGMENTED, SEGMENT_ITEM, CHIP_BASE]) expect(c).toContain("rounded-pill");
    for (const c of [SEGMENT_ITEM, CHIP_BASE]) expect(c).toContain("min-h-hit");
    expect(CHIP_INACTIVE).toContain("var(--line-strong)");
  });

  it("cn dedupes the new radius and hit-size names", () => {
    expect(cn("rounded-pill", "rounded-box")).toBe("rounded-box");
    expect(cn("min-h-hit", "min-h-12")).toBe("min-h-12");
    expect(cn("size-hit", "size-8")).toBe("size-8");
  });
});
