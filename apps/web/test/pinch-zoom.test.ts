import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "../src");
// Comments are dropped first: the scan below counts braces, and prose may contain them.
const css = readFileSync(path.join(src, "app/globals.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const layout = readFileSync(path.join(src, "app/[locale]/layout.tsx"), "utf8");

/** Every rule that sets `touch-action` on the root (`html`, `:root`, `body`, with or without a
 *  class or attribute), with whether the innermost `@media` around it is the standalone one. */
function rootTouchRules(): { selector: string; body: string; standalone: boolean }[] {
  const rules: { selector: string; body: string; standalone: boolean }[] = [];
  const re = /([^{}]+)\{([^{}]*touch-action:[^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const selector = m[1].trim();
    if (!/(^|[\s,>+~])(html|:root|body)(?![\w-])/.test(selector)) continue;
    // Walk back through the open blocks to the innermost `@media` that still contains the rule.
    const before = css.slice(0, m.index);
    let depth = 0;
    let media = "";
    for (let i = before.length - 1; i >= 0; i--) {
      if (before[i] === "}") depth++;
      else if (before[i] === "{") {
        if (depth > 0) depth--;
        else {
          const head = before.slice(Math.max(0, before.lastIndexOf("}", i) + 1), i);
          const at = head.slice(head.lastIndexOf("@"));
          if (at.startsWith("@media")) {
            media = at;
            break;
          }
        }
      }
    }
    rules.push({ selector, body: m[2], standalone: /display-mode:\s*standalone/.test(media) });
  }
  return rules;
}

describe("pinch zoom", () => {
  it("is off in the installed app", () => {
    const rules = rootTouchRules();
    expect(rules).toHaveLength(1);
    expect(rules[0].selector).toBe("html");
    expect(rules[0].standalone).toBe(true);
    expect(rules[0].body).toMatch(/touch-action:\s*pan-x pan-y/);
  });

  it("stays on in a browser tab", () => {
    // No root rule outside the standalone block: `:root`, `html.dark`, `body` included.
    expect(rootTouchRules().filter((r) => !r.standalone)).toEqual([]);
    // The viewport meta must not lock the scale either: that would apply everywhere.
    expect(layout).not.toMatch(/userScalable|maximumScale/);
  });
});
