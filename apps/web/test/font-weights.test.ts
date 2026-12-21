import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";
import { describe, expect, it } from "vitest";

/**
 * Jost is self-hosted at a fixed set of weights (`[locale]/layout.tsx`). A utility, inline style
 * or SVG attribute that asks for any other weight makes the browser synthesise it (a smeared
 * faux bold). This pins the loaded weights, what each `font-*` weight utility really compiles to,
 * and every weight the source asks for, together.
 */
const ROOT = resolve(__dirname, "../../..");
const SRC = resolve(__dirname, "../src");
const layout = readFileSync(resolve(SRC, "app/[locale]/layout.tsx"), "utf8");
const css = readFileSync(resolve(SRC, "app/globals.css"), "utf8");

const loaded = (() => {
  const call = /Jost\(\{[\s\S]*?weight:\s*\[([^\]]*)\]/.exec(layout);
  expect(call, "Jost(...) with a weight list in layout.tsx").not.toBeNull();
  return [...call![1]!.matchAll(/"(\d{3})"/g)].map((m) => Number(m[1]));
})();

/** Tailwind's stock weights, used when the theme does not override `--font-weight-<name>`. */
const STOCK: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};

async function compiledWeights(): Promise<Record<string, number>> {
  const compiler = await compile(css, { base: ROOT, onDependency() {} });
  const out = compiler.build(Object.keys(STOCK).map((n) => `font-${n}`));
  const weights: Record<string, number> = {};
  for (const [, name, value] of out.matchAll(
    /\.font-([a-z]+)\s*\{[^}]*?font-weight:\s*([^;]+);/g,
  )) {
    const literal = Number(value);
    weights[name!] = Number.isFinite(literal) ? literal : STOCK[name!]!;
  }
  return weights;
}

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => [f, readFileSync(resolve(SRC, f), "utf8")] as const);

describe("font weights", () => {
  it("loads Jost at exactly DESIGN.md's weights, 300 to 600", () => {
    expect(loaded).toEqual([300, 400, 500, 600]);
  });

  it("compiles semibold to 600, the heaviest loaded weight, with no override of bold", async () => {
    const weights = await compiledWeights();
    expect(weights.semibold).toBe(600);
    expect(css).not.toMatch(/--font-weight-bold/);
  }, 30_000);

  it("does not use font-bold anywhere", () => {
    const users = sources
      .filter(([, code]) => /(?<![\w-])font-bold(?![\w-])/.test(code))
      .map(([file]) => file);
    expect(users).toEqual([]);
  });

  it("never asks for a weight Jost is not loaded at", async () => {
    const weights = await compiledWeights();
    const offenders: string[] = [];
    for (const [file, code] of sources) {
      for (const [, name] of code.matchAll(
        /(?<![\w-])font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)(?![\w-])/g,
      )) {
        if (!loaded.includes(weights[name!]!))
          offenders.push(`${file}: font-${name} (${weights[name!]})`);
      }
      // Arbitrary values, inline styles and SVG attributes bypass the theme entirely.
      for (const [match, value] of code.matchAll(
        /font-\[(\d{3})\]|fontWeight[=:]\s*\{?\s*["']?(\d{3})/g,
      )) {
        const weight = Number(value ?? /\d{3}/.exec(match)![0]);
        if (!loaded.includes(weight)) offenders.push(`${file}: ${match}`);
      }
    }
    expect(offenders).toEqual([]);
  }, 30_000);
});
