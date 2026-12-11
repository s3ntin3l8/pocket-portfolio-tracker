import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "../src");
const css = readFileSync(path.join(src, "app/globals.css"), "utf8");
const layout = readFileSync(path.join(src, "app/[locale]/layout.tsx"), "utf8");

/** Every `html { … }` rule body in the stylesheet, with whether a standalone block holds it. */
function htmlRules(): { body: string; standalone: boolean }[] {
  const rules: { body: string; standalone: boolean }[] = [];
  const re = /(^|[\s,}])html\s*\{([^}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const before = css.slice(0, m.index);
    // The innermost `@media` still open at this point.
    const opens = [...before.matchAll(/@media[^{]*\{/g)];
    const last = opens.at(-1);
    let standalone = false;
    if (last) {
      const inner = before.slice(last.index! + last[0].length);
      const depth = (inner.match(/\{/g)?.length ?? 0) - (inner.match(/\}/g)?.length ?? 0);
      standalone = depth >= 0 && /display-mode:\s*standalone/.test(last[0]);
    }
    rules.push({ body: m[2], standalone });
  }
  return rules;
}

describe("pinch zoom", () => {
  it("is off in the installed app", () => {
    const rule = htmlRules().find((r) => /touch-action:/.test(r.body));
    expect(rule).toBeDefined();
    expect(rule!.standalone).toBe(true);
    expect(rule!.body).toMatch(/touch-action:\s*pan-x pan-y/);
  });

  it("stays on in a browser tab", () => {
    for (const r of htmlRules().filter((x) => !x.standalone)) {
      expect(r.body).not.toMatch(/touch-action:/);
    }
    expect(css).not.toMatch(/body\s*\{[^}]*touch-action:/);
    // The viewport meta must not lock the scale either: that would apply everywhere.
    expect(layout).not.toMatch(/userScalable|maximumScale/);
  });
});
