import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "../src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// Files allowed to use a Tailwind default shadow (path relative to src). Keep empty: DESIGN.md
// › Shadow Vocabulary defines only `shadow-modal` and `shadow-sheet-up`; resting surfaces have none.
const ALLOW: string[] = [];

const DEFAULT_SHADOW = /(?<![\w-])(?:[\w[\]-]+:)*shadow-(?:sm|md|lg|xl|2xl)(?![\w-])/;

describe("shadow vocabulary", () => {
  it("uses no Tailwind default shadow outside the allow list", () => {
    const offenders = walk(src)
      .filter((f) => /\.(tsx?|css)$/.test(f))
      .map((f) => path.relative(src, f))
      .filter((f) => !ALLOW.includes(f))
      .filter((f) => DEFAULT_SHADOW.test(readFileSync(path.join(src, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("recognises the classes it forbids", () => {
    for (const c of ["shadow-lg", "md:shadow-sm", "max-md:shadow-xl", "hover:shadow-2xl"]) {
      expect(DEFAULT_SHADOW.test(`class="${c}"`)).toBe(true);
    }
    for (const c of ["shadow-modal", "shadow-sheet-up", "shadow-none", "tab:shadow-modal"]) {
      expect(DEFAULT_SHADOW.test(`class="${c}"`)).toBe(false);
    }
  });
});
