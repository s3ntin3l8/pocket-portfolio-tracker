"use client";

import { useState, useEffect, useId, useRef } from "react";
import { TaxBox } from "./tax-table";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { dismissSaveToast, showSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";
import { NumberField } from "@/components/ui/number-field";
import { stripTrailingDot } from "@/lib/number-format";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ErrorBanner } from "@/components/ui/error-banner";
import { cn } from "@/lib/utils";

type LoadStatus = "loading" | "loaded" | "error";

export function LossCarryforwardEditor({
  holderId,
  currentYear,
  tone,
  className,
}: {
  holderId: string;
  currentYear: number;
  /** `side`: the quiet secondary box (the report's side column). */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Tax");
  const tToast = useTranslations("SaveToast");
  const tError = useTranslations("Error");
  const tDataState = useTranslations("DataState");
  const api = useApiClient();
  const router = useRouter();
  // `taxYear` is the year the carry-forward is *applied in* (see
  // lossCarryForwardFor on the API side), not the year it originated from — so this
  // must default to, and include, the year currently on screen.
  const uid = useId();
  const [year, setYear] = useState(currentYear);
  const [stock, setStock] = useState("");
  const [general, setGeneral] = useState("");
  const [saving, setSaving] = useState(false);
  // The load's outcome, tagged with the request it belongs to. A result only counts
  // for the holder/year it was fetched for — any other request (another year, a
  // retry) puts the editor back into "loading", so an amount the user never saw
  // loaded can never be saved.
  const [load, setLoad] = useState<{ key: string; status: LoadStatus }>({
    key: "",
    status: "loading",
  });
  const [reloadToken, setReloadToken] = useState(0);
  const loadKey = `${holderId}|${year}|${reloadToken}`;
  const status: LoadStatus = load.key === loadKey ? load.status : "loading";
  // A minus sign typed into an amount is stripped (a loss pot is a positive
  // magnitude) — remember that we did, so the UI can say so instead of silently
  // changing the number the user typed.
  const [negativeIgnored, setNegativeIgnored] = useState({ stock: false, general: false });
  const clearedKeyRef = useRef<string | null>(null);
  // What the server holds for the year on screen (as loaded, then as last saved): Undo writes
  // it back.
  const savedRef = useRef<{ year: number; stock: string; general: string } | null>(null);
  // The year on screen now: Undo runs from a toast created on an earlier render, when another
  // year may have been on screen.
  const yearRef = useRef(year);
  useEffect(() => {
    yearRef.current = year;
  }, [year]);

  useEffect(() => {
    let cancelled = false;
    const key = loadKey;
    if (clearedKeyRef.current !== key) {
      // A different holder/year/retry: the amounts on screen belong to the previous
      // request and must not be presented — let alone saved — as the new ones.
      clearedKeyRef.current = key;
      setStock("");
      setGeneral("");
      // The previous verdict belongs to the previous request. It must be dropped, not
      // carried over: revisiting a year (2026 → 2025 → 2026) makes the *new* key equal
      // the old one again, and a stale "loaded" would otherwise make the blanked
      // fields saveable — saving an empty set clears every pot for that year.
      setLoad({ key: "", status: "loading" });
      // The "a minus sign was dropped" hint described the amounts that were just
      // cleared; it must not survive into the new request.
      setNegativeIgnored({ stock: false, general: false });
    }
    api
      .getLossCarryforward(holderId, year)
      .then((res) => {
        if (cancelled) return;
        const stockEntry = res.entries.find((e) => e.pot === "stock");
        const generalEntry = res.entries.find((e) => e.pot === "general");
        setStock(stockEntry?.amount ?? "0");
        setGeneral(generalEntry?.amount ?? "0");
        savedRef.current = {
          year,
          stock: stockEntry?.amount ?? "",
          general: generalEntry?.amount ?? "",
        };
        setLoad((prev) =>
          prev.key === key && prev.status === "loaded" ? prev : { key, status: "loaded" },
        );
      })
      .catch(() => {
        // Don't swallow the failure: the amounts are unknown, and letting the user
        // save an unknown amount would overwrite the real carry-forward with zeros.
        if (cancelled) return;
        setLoad((prev) =>
          prev.key === key && prev.status === "error" ? prev : { key, status: "error" },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [api, holderId, year, loadKey]);

  /** The entries the API stores for these amounts: an emptied field means "no carry-forward for
   *  this pot" (the API replaces the whole set for the year, so leaving it out clears it). */
  const entriesOf = (amounts: { stock: string; general: string }) =>
    (
      [
        { pot: "stock", amount: stripTrailingDot(amounts.stock) },
        { pot: "general", amount: stripTrailingDot(amounts.general) },
      ] as { pot: "stock" | "general"; amount: string }[]
    ).filter((e) => e.amount.trim() !== "");

  const handleSave = async () => {
    // Only ever save what the user saw loaded: while the load is in flight, or after
    // it failed, the amounts on screen are unknown.
    if (status !== "loaded") return;
    setSaving(true);
    const before = savedRef.current?.year === year ? savedRef.current : null;
    const attempted = { year, stock, general };
    try {
      // The canonical amounts go out as entered — no `|| "0"` fallback, which would
      // silently write a zero over a real carry-forward.
      await api.setLossCarryforward(holderId, { taxYear: year, entries: entriesOf(attempted) });
      savedRef.current = attempted;
      showSaveToast({
        message: t("lossCarryforward.success"),
        action: before
          ? { label: tToast("undo"), onAction: () => void undo(before, attempted) }
          : undefined,
      });
      // Refresh server-rendered tax figures (estimated tax, allowance usage, harvest
      // suggestions) that depend on carry-forward data. A single post-save refresh is
      // safe — the mount-path fetch already populated local state, so there's no
      // re-render cascade.
      router.refresh();
    } catch {
      showSaveToast({
        message: tToast("failed"),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void handleSave() },
      });
    } finally {
      setSaving(false);
    }
  };

  /** Undo: write the amounts the year held before the save back, and show them. */
  const undo = async (
    before: { year: number; stock: string; general: string },
    after: { year: number; stock: string; general: string },
  ) => {
    try {
      await api.setLossCarryforward(holderId, {
        taxYear: before.year,
        entries: entriesOf(before),
      });
      savedRef.current = before;
      if (before.year === yearRef.current) {
        setStock(before.stock === "" ? "0" : before.stock);
        setGeneral(before.general === "" ? "0" : before.general);
      }
      dismissSaveToast();
      router.refresh();
    } catch {
      showSaveToast({
        message: tToast("failed"),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void undo(before, after) },
      });
    }
  };

  const years = Array.from({ length: 10 }, (_, i) => currentYear - i);

  // Entered as a positive figure (a loss amount, per the labels/hints below) — strip
  // any minus sign rather than silently netting to zero downstream (compute.ts clamps
  // negative carry-forward to 0 with no feedback to the user).
  const handleAmountChange = (pot: "stock" | "general", raw: string, hadMinus: boolean) => {
    const sanitized = raw.replace(/^-/, "");
    // A dropped minus sign silently changes the number, so flag it: keep the hint
    // up while the user keeps typing the amount, drop it once the field is emptied.
    setNegativeIgnored((prev) => ({
      ...prev,
      [pot]: hadMinus || (raw !== "" && prev[pot]),
    }));
    if (pot === "stock") setStock(sanitized);
    else setGeneral(sanitized);
  };

  const field = (pot: "stock" | "general", value: string, label: string, hint: string) => (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={`lcf-${uid}-${pot}`} className="min-h-5 @min-[26rem]:min-h-10">
        {label}
      </Label>
      <span className="relative flex">
        <NumberField
          id={`lcf-${uid}-${pot}`}
          value={value}
          readOnly={status !== "loaded"}
          aria-busy={status === "loading"}
          onValueChange={(raw, hadMinus) => handleAmountChange(pot, raw, hadMinus)}
          className="pr-14"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-body-sm text-muted-foreground"
        >
          EUR
        </span>
      </span>
      <p className="text-body-sm text-muted-foreground">
        {status === "loading" ? t("lossCarryforward.loading") : hint}
      </p>
      {negativeIgnored[pot] && (
        <p role="status" className="text-body-sm text-muted-foreground">
          {t("lossCarryforward.negativeIgnored")}
        </p>
      )}
    </div>
  );

  return (
    <TaxBox title={t("lossCarryforward.title")} className={cn("@container", className)} tone={tone}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">
        {t("lossCarryforward.description")}
      </p>

      {status === "error" && (
        <div className="grid justify-items-start gap-2">
          <ErrorBanner>
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{tError("title")}</span>
              <span>{t("lossCarryforward.loadError")}</span>
            </span>
          </ErrorBanner>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadToken((n) => n + 1)}
            disabled={saving}
          >
            {tDataState("retry")}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 @min-[26rem]:grid-cols-3">
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`lcf-${uid}-year`} className="min-h-5 @min-[26rem]:min-h-10">
            {t("lossCarryforward.yearLabel")}
          </Label>
          <Select
            id={`lcf-${uid}-year`}
            value={String(year)}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        </div>
        {field("stock", stock, t("lossCarryforward.stockLabel"), t("lossCarryforward.stockHint"))}
        {field(
          "general",
          general,
          t("lossCarryforward.generalLabel"),
          t("lossCarryforward.generalHint"),
        )}
      </div>

      <div className="mt-auto flex justify-end">
        <Button onClick={handleSave} disabled={saving || status !== "loaded"}>
          {saving ? t("lossCarryforward.saving") : t("lossCarryforward.save")}
        </Button>
      </div>
    </TaxBox>
  );
}
