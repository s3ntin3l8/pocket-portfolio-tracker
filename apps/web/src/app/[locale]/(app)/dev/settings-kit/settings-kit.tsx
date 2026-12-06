"use client";

import * as React from "react";
import { ArrowUpRight, ShieldCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/page-header";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleRow } from "@/components/ui/toggle-row";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { CreateDialog } from "@/components/ui/create-dialog";
import { showSaveToast, useSaveToast } from "@/components/ui/save-toast";
import {
  SettingsColumns,
  SettingsFrame,
  SettingsSection,
} from "@/components/settings-frame/settings-frame";
import { JumpPills, jumpPillClass } from "@/components/settings-frame/jump-pills";
import { MenuTile, SettingsMenu } from "@/components/settings-frame/settings-menu";
import { useAutoSave, useAutoSaveField } from "@/lib/use-auto-save";

/** A demo token name: generic, no account specifics. */
const DEMO_TOKEN = "Laptop CLI";

export function SettingsKit({
  toast,
  dialog,
  fail,
}: {
  toast?: string;
  dialog?: string;
  fail: boolean;
}) {
  const t = useTranslations("Settings");
  const tf = useTranslations("SettingsFrame");
  const ts = useTranslations("SaveToast");
  const save = useSaveToast();

  // A stand-in request: resolves (or, with `?fail=1`, rejects) after a short delay.
  const request = React.useCallback(
    () =>
      new Promise<void>((resolve, reject) =>
        setTimeout(() => (fail ? reject(new Error("demo")) : resolve()), 250),
      ),
    [fail],
  );

  const history = useAutoSave({ value: false, save: request });
  const shortcuts = useAutoSave({ value: true, save: request });
  const age = useAutoSaveField({
    value: "67",
    save: request,
    validate: (v) => (/^\d{2}$/.test(v) && +v >= 40 && +v <= 90 ? null : "40–90"),
  });

  const [confirmOpen, setConfirmOpen] = React.useState(dialog === "confirm");
  const [createOpen, setCreateOpen] = React.useState(dialog === "create");
  const [tokenName, setTokenName] = React.useState("");

  // `?toast=` draws the toast on arrival and keeps it, so a still can capture it.
  React.useEffect(() => {
    if (toast === "saved") {
      showSaveToast({
        message: ts("saved"),
        action: { label: ts("undo"), onAction: () => {} },
        duration: Infinity,
      });
    } else if (toast === "failed") {
      showSaveToast({
        message: ts("failed"),
        tone: "failure",
        action: { label: ts("retry"), onAction: () => {} },
        duration: Infinity,
      });
    } else if (toast === "done") {
      showSaveToast({ message: t("tokensCreatedTitle"), duration: Infinity });
    }
  }, [toast, t, ts]);

  const sections = [
    { id: "investing", label: t("navInvesting") },
    { id: "preferences", label: t("preferences") },
    { id: "assistant", label: t("assistantLabel") },
    { id: "maintenance", label: t("integrityTitle") },
  ];

  const adminPill = (
    <Link href="/admin" aria-label={tf("adminPill")} className={jumpPillClass()}>
      <ShieldCheck aria-hidden />
      <span>{t("adminLink")}</span>
      <TriangleAlert aria-hidden />
      <ArrowUpRight aria-hidden />
    </Link>
  );

  return (
    <SettingsFrame
      header={<PageHeader title={t("title")} className="mb-0" />}
      pills={<JumpPills items={sections} label={tf("jumpLabel")} trailing={adminPill} />}
    >
      <SettingsMenu label={t("title")} className="tab:hidden">
        <MenuTile
          href="/settings/portfolios"
          title={t("portfoliosLink")}
          value={t("portfoliosDesc")}
        />
        <MenuTile
          href="/admin"
          title={t("adminLink")}
          value={t("adminDesc")}
          status={t("integrityTitle")}
          alert
        />
        {sections.map((s) => (
          <MenuTile key={s.id} href={`#${s.id}`} title={s.label} value={t("navDataSub")} />
        ))}
      </SettingsMenu>

      <SettingsColumns
        sticky
        sideFrom="tab"
        main={
          <>
            <SettingsSection id="investing" label={t("navInvesting")}>
              <BentoBox title={t("retirementLabel")}>
                <label className="grid gap-2">
                  <span className="text-body-sm text-muted-foreground">{t("retirementAge")}</span>
                  <Input inputMode="numeric" className="max-w-40" {...age.inputProps} />
                  {age.error && <span className="text-body-sm">{age.error}</span>}
                </label>
                <p className="text-body-sm text-muted-foreground">{t("investingTaxNoteDe")}</p>
              </BentoBox>
            </SettingsSection>
            <SettingsSection id="preferences" label={t("preferences")}>
              <BentoBox title={t("preferences")}>
                <ToggleRow
                  id="kit-shortcuts"
                  label={t("shortcutsLabel")}
                  checked={shortcuts.value}
                  onCheckedChange={(v) => void shortcuts.commit(v)}
                />
              </BentoBox>
            </SettingsSection>
            <SettingsSection id="assistant" label={t("assistantLabel")}>
              <BentoBox title={t("assistantLabel")}>
                <ToggleRow
                  id="kit-history"
                  label={t("assistantHistoryLabel")}
                  hint={t("assistantHistoryHint")}
                  checked={history.value}
                  onCheckedChange={(v) => void history.commit(v)}
                />
              </BentoBox>
              <BentoBox title={t("tokens")}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-body">{DEMO_TOKEN}</span>
                  <Button variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
                    {t("tokensRevoke")}
                  </Button>
                </div>
                <Button className="justify-self-start" onClick={() => setCreateOpen(true)}>
                  {t("tokensCreate")}
                </Button>
              </BentoBox>
            </SettingsSection>
            <SettingsSection id="maintenance" label={t("integrityTitle")}>
              <BentoBox title={t("integrityTitle")}>
                <p className="text-body text-muted-foreground">{t("integrityHint")}</p>
                {/* Enough height that the page scrolls and the last pill is reached at the end. */}
                <div className="h-[60vh]" aria-hidden />
              </BentoBox>
            </SettingsSection>
          </>
        }
        side={
          <>
            <BentoBox title={t("portfoliosLink")} tone="side">
              <p className="text-body-sm text-muted-foreground">{t("portfoliosDesc")}</p>
            </BentoBox>
            <BentoBox title={t("adminLink")} tone="side">
              <p className="text-body-sm text-muted-foreground">{t("adminDesc")}</p>
            </BentoBox>
          </>
        }
      />

      {/* The default rule: a 22rem side column from 1200px, stacked under its main box below. */}
      <SettingsSection id="accounts-style" label={t("portfoliosLink")}>
        <SettingsColumns
          main={
            <BentoBox title={t("portfoliosLink")}>
              <p className="text-body">{t("portfoliosDesc")}</p>
            </BentoBox>
          }
          side={
            <BentoBox title={t("navData")} tone="side">
              <p className="text-body-sm text-muted-foreground">{t("navDataSub")}</p>
            </BentoBox>
          }
        />
        {/* A full-width section: main column's left edge to the side column's right edge. */}
        <BentoBox title={t("integrityTitle")}>
          <p className="text-body-sm text-muted-foreground">{t("adminDesc")}</p>
        </BentoBox>
      </SettingsSection>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        sheetOnMobile
        title={`${t("tokensRevoke")}?`}
        subject={DEMO_TOKEN}
        description={t("tokensHint")}
        confirmLabel={t("tokensRevoke")}
        onConfirm={() => {
          setConfirmOpen(false);
          save.done(t("tokensRevoke"));
        }}
      />
      <CreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("tokensCreateTitle")}
        submitLabel={t("tokensCreate")}
        submitDisabled={tokenName.trim() === ""}
        onSubmit={() => {
          setCreateOpen(false);
          save.done(t("tokensCreatedTitle"));
        }}
      >
        <label className="grid gap-2">
          <span className="text-body-sm text-muted-foreground">{t("tokensName")}</span>
          <Input
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder={t("tokensNamePlaceholder")}
          />
        </label>
      </CreateDialog>
    </SettingsFrame>
  );
}
