"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Info, ShieldCheck, TriangleAlert } from "lucide-react";
import type {
  ApiClient,
  IntegrityAbstention,
  IntegrityFinding,
  IntegrityReport,
} from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import { SettingsGroup } from "@/components/settings-page/parts";
import {
  setIntegrityReport,
  useCheckedDate,
  useIntegrityReport,
} from "@/components/settings-page/integrity-store";

/** The slice of the API client this panel needs (injectable for tests). */
export type IntegrityCheckClient = Pick<ApiClient, "getIntegrityReport">;

type State =
  | { status: "idle" }
  | { status: "running" }
  // A failed run is NOT "no findings": it gets its own state and message, never the all-clear.
  | { status: "error" }
  | { status: "done"; report: IntegrityReport };

/**
 * Settings › Maintenance › Data checks: runs the same consistency checks as `npm run integrity`
 * (docs/integrity.md) on demand, from "Run checks" / "Run again" on the group's heading row. A
 * finding is evidence that two figures disagree (rule, scope, expected vs actual), not a verdict
 * on which one is wrong, so the panel shows the numbers as the API reports them and never
 * recomputes or "fixes" them. The report is shared (`integrity-store`) with the side column's
 * status row and the phone menu's Maintenance tile.
 */
export function IntegrityCheckPanel({
  client,
  lead = false,
}: {
  client: IntegrityCheckClient;
  /** The first group on the phone sub-page (sentence-case title). */
  lead?: boolean;
}) {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const locale = useLocale();
  const checkedDate = useCheckedDate(locale);
  const shared = useIntegrityReport();
  // Only the run in progress is local; the report itself is always the shared one.
  const [runState, setRunState] = useState<"idle" | "running" | "error">("idle");
  const state: State =
    runState !== "idle"
      ? { status: runState }
      : shared
        ? { status: "done", report: shared }
        : { status: "idle" };

  async function run() {
    if (runState === "running") return;
    setRunState("running");
    try {
      setIntegrityReport(await client.getIntegrityReport());
      setRunState("idle");
    } catch {
      setRunState("error");
    }
  }

  return (
    <SettingsGroup
      title={t("integrityTitle")}
      lead={lead}
      action={
        <Button variant="outline" size="sm" onClick={run} disabled={state.status === "running"}>
          {state.status === "running" ? (
            <>
              <Spinner className="size-4" />
              {t("integrityRunning")}
            </>
          ) : state.status === "idle" ? (
            t("integrityRun")
          ) : (
            t("integrityRerun")
          )}
        </Button>
      }
    >
      {state.status === "idle" && (
        <p className="text-body-sm text-muted-foreground">{t("integrityHint")}</p>
      )}

      <div aria-live="polite" className="grid gap-3">
        {state.status === "error" && <ErrorBanner>{t("integrityError")}</ErrorBanner>}

        {state.status === "done" && (
          <div className="flex items-start gap-2.5">
            {/* Ink, not green or red: colour means gain or loss only (DESIGN.md). The shield is
                only for "nothing found AND nothing skipped"; any skip gets the info icon. */}
            {state.report.findings.length > 0 ? (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
            ) : state.report.abstentions?.length === 0 ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
            ) : (
              <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <div className="min-w-0">
              <p className="text-body font-medium">
                {state.report.findings.length > 0
                  ? t("integrityFound", { count: state.report.findings.length })
                  : t("integrityOk", {
                      rules: state.report.rulesRun.length,
                      portfolios: state.report.portfolioCount,
                    })}
              </p>
              <p className="text-body-sm text-muted-foreground">
                {tp("integrityMeta", {
                  when: checkedDate(state.report.checkedAt),
                  rules: state.report.rulesRun.length,
                  portfolios: state.report.portfolioCount,
                })}
              </p>
            </div>
          </div>
        )}

        {state.status === "done" && state.report.findings.length > 0 && (
          <ul className="grid border-t border-line desk:grid-cols-2 desk:gap-x-8">
            {state.report.findings.map((f, i) => (
              <li
                key={`${f.rule}:${f.scope}:${i}`}
                className="grid content-start gap-1 border-b border-line py-3"
              >
                <p className="text-body font-medium">{ruleText(t, f)}</p>
                <p className="text-body-sm text-muted-foreground">
                  {scopeText(t, f.scope)}
                  <span className="mx-1.5" aria-hidden>
                    ·
                  </span>
                  <code>{f.rule}</code>
                </p>
                <dl className="grid grid-cols-3 gap-2 text-body-sm">
                  <Figure label={t("integrityExpected")} value={f.expected} />
                  <Figure label={t("integrityActual")} value={f.actual} />
                  <Figure label={t("integrityDiff")} value={f.diff} />
                </dl>
              </li>
            ))}
          </ul>
        )}

        {state.status === "done" && (state.report.abstentions?.length ?? 0) > 0 && (
          <Skipped t={t} abstentions={state.report.abstentions!} />
        )}
      </div>
    </SettingsGroup>
  );
}

/**
 * Where a rule skipped data instead of comparing it. Those scopes are not known to be consistent,
 * so they are listed, never folded into the all-clear.
 */
function Skipped({ t, abstentions }: { t: T; abstentions: IntegrityAbstention[] }) {
  const groups = new Map<string, { rule: string; reason: string; count: number }>();
  for (const a of abstentions) {
    const key = `${a.rule}|${a.reason}`;
    const g = groups.get(key) ?? { rule: a.rule, reason: a.reason, count: 0 };
    g.count++;
    groups.set(key, g);
  }
  return (
    <div className="space-y-1 text-body-sm text-muted-foreground">
      <p className="font-medium">{t("integrityNotCompared", { count: abstentions.length })}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {[...groups.values()].map((g) => (
          <li key={`${g.rule}|${g.reason}`}>
            {ruleName(t, g.rule)} — {reasonText(t, g.reason)}
            {g.count > 1 ? ` (${g.count})` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      {/* The API's own string, untouched: evidence is shown, not recomputed. */}
      <dd className="tabular truncate font-medium text-foreground" title={value}>
        {value}
      </dd>
    </div>
  );
}

type T = ReturnType<typeof useTranslations>;

/** The rule's plain-language meaning; a rule the web does not know yet falls back to the API's text. */
function ruleText(t: T, f: IntegrityFinding): string {
  const key = `integrityRule_${f.rule}`;
  return t.has(key) ? t(key) : f.message;
}

/** A rule named for a skip line: its meaning, or its id when the web does not know it yet. */
function ruleName(t: T, rule: string): string {
  const key = `integrityRule_${rule}`;
  return t.has(key) ? t(key) : rule;
}

/** Why a rule skipped; an unknown reason code from a newer server is shown as is. */
function reasonText(t: T, reason: string): string {
  const key = `integrityAbstain_${reason}`;
  return t.has(key) ? t(key) : reason;
}

function scopeText(t: T, scope: string): string {
  if (scope === "networth") return t("integrityScopeNetworth");
  return t("integrityScopePortfolio", { id: scope.replace(/^portfolio:/, "").slice(0, 8) });
}
