import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md, The Loss Red Exception Rule: colour is for money earned or lost and the depot code.
 * The loss red's one other job is danger (the destructive button, error text, an invalid
 * field's outline). Status and attention marks (a failed job, an alert icon on a pill, the
 * Activity badge, an anomaly icon) are ink; their icon and words carry the meaning.
 * (The `tint()` helper has no red tone at all, so the type checker keeps chips and badges ink.)
 */
const SRC = resolve(__dirname, "../src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) =>
  /\.tsx?$/.test(f),
);
const read = (f: string) => readFileSync(resolve(SRC, f), "utf8");

const COLOURED =
  /(?<![\w-])(?:text|bg|fill|stroke|border|ring|outline|shadow)-(?:destructive|success|loss|red-\d+)/;
const RAW_RED = /var\(--(?:color-)?destructive[\w-]*\)/;

describe("status and error marks are ink", () => {
  it("no status icon carries a red or green class", () => {
    // Up to the tag's own end (`/>` or a `>` not part of an arrow `=>`).
    const icon =
      /<(?:TriangleAlert|AlertTriangle|AlertCircle|CircleAlert|XCircle|CircleX|Clock|KeyRound|ShieldAlert|Check|CheckCircle2|CircleCheck)\b(?:[^>]|=>)*>/g;
    const offenders: string[] = [];
    for (const f of files) {
      for (const tag of read(f).match(icon) ?? []) {
        if (COLOURED.test(tag) || RAW_RED.test(tag)) offenders.push(`${f}: ${tag}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("status-only components never use the loss red or the gain green", () => {
    const statusOnly = [
      "components/admin/attention-strip.tsx",
      "components/admin/admin-view.tsx",
      "components/admin/bits.tsx",
      "components/admin/market-section.tsx",
      "components/settings-frame/jump-pills.tsx",
      "components/settings-page/settings-view.tsx",
      "components/accounts/accounts-overview.tsx",
      "components/broker/reconcile-summary.tsx",
      "components/transactions-table/banners.tsx",
      "components/transactions-table/row-parts.tsx",
      "components/import-flow/parsing-step.tsx",
      "components/import-flow/review-step.tsx",
      "components/merge-dialog.tsx",
      "components/frame-nav.tsx",
    ];
    for (const f of statusOnly) {
      const code = read(f);
      expect(code, f).not.toMatch(COLOURED);
      expect(code, f).not.toMatch(RAW_RED);
    }
  });

  it("in status panels the loss red is only error text (role=alert)", () => {
    // These show test results, job runs and tool steps in ink, beside real error messages.
    const panels = [
      "components/admin/ai-section.tsx",
      "components/admin/storage-section.tsx",
      "components/admin/jobs.tsx",
      "components/assistant/assistant-panel.tsx",
    ];
    for (const f of panels) {
      const code = read(f);
      expect(code, f).not.toMatch(RAW_RED);
      for (const line of code.split("\n")) {
        if (COLOURED.test(line)) expect(line, f).toContain('role="alert"');
      }
    }
  });

  it("a button or menu row never paints itself red; only the destructive variant does", () => {
    // A control that only starts a delete is neutral (outline or ghost, icon + label); the red
    // fill belongs to the confirm step and comes from `variant="destructive"`, never a class.
    const tag = /<(?:Button|DropdownMenuItem)\b(?:[^>]|=>)*>/g;
    const offenders: string[] = [];
    for (const f of files) {
      if (f.startsWith("components/ui/")) continue;
      const code = read(f);
      for (const t of code.match(tag) ?? []) {
        if (COLOURED.test(t) || RAW_RED.test(t)) offenders.push(`${f}: ${t}`);
      }
      // The broker card's ⋯ menu builds its row classes away from the tag.
      if (/focus:text-destructive/.test(code)) offenders.push(`${f}: focus:text-destructive`);
    }
    expect(offenders).toEqual([]);
  });

  it("the raw loss red is only an invalid field's outline", () => {
    const allowed = new Set([
      "components/ui/input.tsx",
      "components/ui/select.tsx",
      "components/ui/date-picker.tsx",
      // Gain/loss areas of the money charts.
      "components/charts/contributions-chart.tsx",
      "components/charts/savings-chart.tsx",
    ]);
    const users = files.filter((f) => RAW_RED.test(read(f)) && !allowed.has(f));
    expect(users).toEqual([]);
  });
});
