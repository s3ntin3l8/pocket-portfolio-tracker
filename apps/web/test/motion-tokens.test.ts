import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
const uiDir = path.resolve(__dirname, "../src/components/ui");
const srcDir = path.resolve(__dirname, "../src");

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(full));
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

/** The attribute text between `from` and the closing `>` of the JSX tag that contains it. */
function openingTagAt(src: string, from: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < src.length; i += 1) {
    const ch = src[i]!;
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (ch === ">" && depth === 0) return src.slice(from, i);
  }
  return src.slice(from);
}

/** Each JSX opening tag's full range and attribute text, so attribute order does not matter. */
function openingTagRanges(src: string): { start: number; end: number; attrs: string }[] {
  const tags: { start: number; end: number; attrs: string }[] = [];
  for (const match of src.matchAll(/<[A-Za-z][\w.$]*(?=[\s/>])/g)) {
    const attrs = openingTagAt(src, match.index! + match[0].length);
    tags.push({
      start: match.index!,
      end: match.index! + match[0].length + attrs.length + 1,
      attrs,
    });
  }
  return tags;
}

/** Offenders in one source file: triggers whose aria-controls has no matching Collapsible. */
function disclosureOffenders(src: string, rel: string): string[] {
  const offenders: string[] = [];
  if (!/\baria-expanded\b/.test(src)) return offenders;
  const panelIds = new Set<string>();
  let idlessPanels = 0;
  for (const match of src.matchAll(/<Collapsible\b/g)) {
    const id = attrValue(openingTagAt(src, match.index! + match[0].length), "id");
    if (id === null) idlessPanels += 1;
    else panelIds.add(id);
  }
  const tags = openingTagRanges(src);
  let idlessTriggers = 0;
  for (const match of src.matchAll(/\baria-expanded\b/g)) {
    const tag = tags.find((t) => t.start <= match.index! && match.index! < t.end);
    const controls = tag ? attrValue(tag.attrs, "aria-controls") : null;
    if (controls === null) idlessTriggers += 1;
    else if (!panelIds.has(controls)) {
      offenders.push(`${rel}: aria-controls ${controls} has no Collapsible panel`);
    }
  }
  if (idlessTriggers > idlessPanels) {
    offenders.push(
      `${rel}: ${idlessTriggers} aria-expanded trigger(s) with no id-less Collapsible`,
    );
  }
  return offenders;
}

/** The raw value of a JSX attribute (string contents or brace-expression contents), normalized. */
function attrValue(attrs: string, name: string): string | null {
  const at = attrs.search(new RegExp(`(?<![\\w-])${name}=`));
  if (at < 0) return null;
  const start = at + name.length + 1;
  const opener = attrs[start];
  if (opener === '"' || opener === "'") {
    const end = attrs.indexOf(opener, start + 1);
    return end < 0 ? null : attrs.slice(start + 1, end);
  }
  if (opener !== "{") return null;
  let depth = 1;
  let quote: string | null = null;
  let value = "";
  for (let i = start + 1; i < attrs.length && depth > 0; i += 1) {
    const ch = attrs[i]!;
    if (quote) {
      value += ch;
      if (ch === "\\") {
        i += 1;
        if (i < attrs.length) value += attrs[i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      value += ch;
    } else if (ch === "{") {
      depth += 1;
      value += ch;
    } else if (ch === "}") {
      depth -= 1;
      if (depth > 0) value += ch;
    } else {
      value += ch;
    }
  }
  return value.replace(/\s+/g, "");
}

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
    expect(plain).toMatch(/--transition-collapsible-unclip:\s*overflow /);
    expect(plain).toMatch(/--transition-collapsible-unclip:[^;]*allow-discrete/);
    expect(reduced).toMatch(/--transition-collapsible:\s*none/);
    expect(reduced).toMatch(/--transition-collapsible-unclip:\s*none/);
  });

  it("shares the height recipe between <details> and the Collapsible wrapper", () => {
    expect(css).toMatch(/interpolate-size:\s*allow-keywords/);
    expect(css).toMatch(/details\.collapsible::details-content/);
    expect(css).toMatch(/\[data-collapsible-panel\]/);
    expect(css).toMatch(
      /@supports selector\(::details-content\) and \(interpolate-size: allow-keywords\)/,
    );
  });

  it("unclips an open section once its height transition settles", () => {
    expect(css).toMatch(
      /\.collapsible\[data-open="true"\] > \[data-collapsible-panel\] \{[^}]*overflow: visible/,
    );
    expect(css).toMatch(/details\.collapsible\[open\]::details-content \{[^}]*overflow: visible/);
  });
});

describe("collapsible consumers", () => {
  it("gives every native <details> the collapsible class", () => {
    const offenders: string[] = [];
    for (const file of tsxFiles(srcDir)) {
      // Strip comments so prose such as "(not a native `<details>`)" is not read as a tag.
      const src = readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      for (const [tag] of src.matchAll(/<details\b[^>]*>/g)) {
        if (!/\bcollapsible\b/.test(tag)) offenders.push(`${path.relative(srcDir, file)}: ${tag}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it.each([
    "components/add-transaction-form/advanced-fields.tsx",
    "components/add-transaction-form/instrument-field.tsx",
    "components/add-transaction-form/receipt.tsx",
    "components/add-transaction-form/type-row.tsx",
    "components/recent-imports-section.tsx",
    "components/income/income-timeline.tsx",
    "components/transactions-table/summary.tsx",
    "components/admin/jobs.tsx",
    "components/tr-connect-flow.tsx",
    "components/waiting-imports-section.tsx",
    "components/admin/ai-section.tsx",
    "components/admin/market-section.tsx",
    "components/admin/storage-section.tsx",
    "components/admin-storage/secret-cell.tsx",
    "components/income/instrument-group-row.tsx",
  ])("%s renders the state-driven Collapsible wrapper", (rel) => {
    const src = readFileSync(path.join(srcDir, rel), "utf8");
    expect(src).toContain('from "@/components/ui/collapsible"');
    expect(src).toMatch(/<Collapsible\b/);
  });

  it("resolves every aria-expanded trigger to a Collapsible panel", () => {
    // Every aria-expanded trigger in a non-excluded file must point at a Collapsible in the same
    // file: a trigger with aria-controls needs a <Collapsible id={...}> with that same target,
    // and a trigger without one needs its own id-less <Collapsible>. Overlays that are not
    // in-flow height disclosures are listed here with why.
    const excluded = [
      // Radix popovers/dialog menus, already animated with --animate-pop-*.
      "components/add-transaction-menu.tsx",
      "components/admin-ai/model-combobox.tsx",
      // Opens the assistant dock/dialog overlay.
      "components/assistant/assistant-button.tsx",
      // Positioned overlays (absolute/fixed), not in-flow height disclosures: the brokerage
      // dropdown in onboarding and the floating About panel in settings.
      "components/onboarding/steps/portfolio-step.tsx",
      "components/settings-page/settings-view.tsx",
      // Class-toggled responsive panel (@2xl:contents), not conditionally unmounted.
      "components/import-review/filter-bar.tsx",
    ];
    const offenders: string[] = [];
    for (const file of tsxFiles(srcDir)) {
      const rel = path.relative(srcDir, file).split(path.sep).join("/");
      if (rel === "components/ui/collapsible.tsx" || excluded.includes(rel)) continue;
      const src = readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      offenders.push(...disclosureOffenders(src, rel));
    }
    expect(offenders).toEqual([]);
  });

  it("resolves a trigger whichever order its aria-controls and aria-expanded come in", () => {
    const src = [
      "export function Panel({ open, id }: { open: boolean; id: string }) {",
      "  return (",
      "    <Collapsible id={id} open={open}>",
      '      <button type="button" aria-controls={id} aria-expanded={open}>Toggle</button>',
      "    </Collapsible>",
      "  );",
      "}",
    ].join("\n");
    expect(disclosureOffenders(src, "synthetic.tsx")).toEqual([]);
  });
});
