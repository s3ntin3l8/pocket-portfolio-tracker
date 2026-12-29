import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";

/**
 * Keys that are read in a way the scan below cannot see. Each entry is a full dotted key
 * and carries a comment naming the file that reads it.
 */
const ALLOWED: string[] = [
  // apps/web/src/lib/market-label.ts looks up `Market.<instrument.market>`; "LSE" reaches it
  // as a raw provider exchange code and is written nowhere in the source.
  "Market.LSE",
];

const REPO = resolve(__dirname, "../../..");
const WEB_SRC = "apps/web/src";
const ROOTS = [
  WEB_SRC,
  "apps/web/public",
  "apps/web/e2e",
  ...readdirSync(join(REPO, "packages")).map((p) => `packages/${p}/src`),
  // The API and packages build some keys' last segments from server codes.
  "services/api/src",
  "scripts",
  "visual",
];
const SKIPPED_DIRS = new Set(["node_modules", "dist", "messages", ".next", ".out"]);
const KEY_PATH = /^[A-Za-z0-9_$.-]+$/;
const SCRIPT = /\.[cm]?[jt]sx?$/;
const TEXT = /\.(json|webmanifest|html|py|sh|ya?ml)$/;

interface Scan {
  /** Identifiers, string literals, and the segments of a literal shaped like a key path. */
  words: Set<string>;
  /** Keys built with a template literal, as a match on a key's dotted tail. */
  templates: RegExp[];
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return SKIPPED_DIRS.has(e.name) ? [] : files(path);
    return /\.test\./.test(e.name) ? [] : [path];
  });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A template counts as a key only when its fixed text is made of key characters and its
 * prefix is long or separated enough to name something: `` `status.${x}` `` and
 * `` `holderType${x}` `` do, `` `t${n}` `` and `` `${name} (${n})` `` do not.
 */
function templatePattern(node: ts.TemplateExpression): RegExp | null {
  const head = node.head.text;
  const fixed = [head, ...node.templateSpans.map((s) => s.literal.text)];
  if (!/^[A-Za-z](?:[A-Za-z0-9]{2,}|[A-Za-z0-9]*[._])/.test(head)) return null;
  if (!fixed.every((part) => /^[A-Za-z0-9_.]*$/.test(part))) return null;
  return new RegExp(`(?:^|\\.)${fixed.map(escape).join("[A-Za-z0-9_]+")}$`);
}

function scanScript(path: string, source: string, scan: Scan, readsTemplates: boolean) {
  // Parsed rather than grepped, so a key named only in a comment is not "read".
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node)) scan.words.add(node.text);
    else if (ts.isStringLiteralLike(node)) {
      // The whole literal too: some keys contain spaces ("North America").
      scan.words.add(node.text);
      if (KEY_PATH.test(node.text)) for (const word of node.text.split(".")) scan.words.add(word);
    } else if (readsTemplates && ts.isTemplateExpression(node)) {
      const pattern = templatePattern(node);
      if (pattern) scan.templates.push(pattern);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest));
}

function scanSources(): Scan {
  const scan: Scan = { words: new Set(), templates: [] };
  for (const root of ROOTS) {
    for (const path of files(join(REPO, root))) {
      if (SCRIPT.test(path)) {
        // Only the web app looks messages up, so only its templates build keys.
        scanScript(path, readFileSync(path, "utf8"), scan, root === WEB_SRC);
      } else if (TEXT.test(path)) {
        for (const word of readFileSync(path, "utf8").match(/[A-Za-z0-9_$]+/g) ?? []) {
          scan.words.add(word);
        }
      }
    }
  }
  return scan;
}

function flatten(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? flatten(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  );
}

describe("message catalogues", () => {
  it("has no key that no code reads", () => {
    const { words, templates } = scanSources();
    const unread = flatten(en).filter(
      (key) =>
        !words.has(key.slice(key.lastIndexOf(".") + 1)) &&
        !templates.some((t) => t.test(key)) &&
        !ALLOWED.includes(key),
    );
    expect(unread.sort()).toEqual([]);
  }, 60_000);
});
