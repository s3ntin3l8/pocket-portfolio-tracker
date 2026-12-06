"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { BackLink } from "@/components/back-button";
import { Eyebrow } from "@/components/ui/eyebrow";
import {
  SettingsColumns,
  SettingsFrame,
  SettingsSection,
} from "@/components/settings-frame/settings-frame";
import { JumpPills, jumpPillClass } from "@/components/settings-frame/jump-pills";
import { SideBox } from "@/components/settings-page/parts";

export const SETTINGS_SECTIONS = ["investing", "preferences", "assistant", "maintenance"] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

export interface AboutText {
  /** The one line shown in the box. */
  lead: string;
  /** The full explanation, behind "More". */
  items: { term: string; text: string }[];
}

export interface SettingsSectionView {
  id: SettingsSectionId;
  label: string;
  node: React.ReactNode;
  about: AboutText;
}

/**
 * Settings (round 5h): one page from 760px, a menu with sub-pages on phones. Every control is
 * rendered once; CSS decides what a width shows:
 *
 * - 760px and up: the title row and the pinned jump pills (+ "Admin" at the right end for admins),
 *   the four sections in the main column, the side column (Accounts, Server, Sign-in, Data checks,
 *   About, version). A sub-route (`/settings/investing`) lands on its section.
 * - Phones: `/settings` is the menu; a sub-route shows its section alone under a back header.
 *   Preferences ends with the Sign-in box (the side column's, the rest of it hidden).
 */
export function SettingsView({
  active,
  sections,
  menu,
  admin,
  side,
}: {
  /** The sub-route's section, or null for `/settings`. */
  active: SettingsSectionId | null;
  sections: SettingsSectionView[];
  /** The phone menu (drawn at `/settings` below 760px). */
  menu: React.ReactNode;
  /** The Admin pill, for admins only. */
  admin: { alert: boolean } | null;
  side: {
    accounts: React.ReactNode;
    server: React.ReactNode;
    signIn: React.ReactNode;
    dataChecks: React.ReactNode;
    version: React.ReactNode;
  };
}) {
  const t = useTranslations("Settings");
  const tf = useTranslations("SettingsFrame");
  const tp = useTranslations("SettingsPage");
  const [marked, setMarked] = React.useState<string | null>(active ?? sections[0]?.id ?? null);
  const current = sections.find((s) => s.id === marked) ?? sections[0]!;
  const activeLabel = sections.find((s) => s.id === active)?.label;

  const adminPill = admin && (
    <Link
      href="/admin"
      aria-label={admin.alert ? `${tf("adminPill")}, ${tp("needsAttention")}` : tf("adminPill")}
      className={jumpPillClass()}
    >
      <ShieldCheck aria-hidden />
      <span>{t("adminLink")}</span>
      {admin.alert && <TriangleAlert aria-hidden />}
      <ArrowUpRight aria-hidden />
    </Link>
  );

  // Phones: only the side column's Sign-in box shows, and only on the Preferences sub-page.
  const phoneOnly = (show: boolean) => (show ? "" : "max-tab:hidden");

  return (
    <SettingsFrame
      header={
        <>
          {/* Phones: the menu's title (named for the outline) or the sub-page's back header. */}
          {active ? (
            <div className="flex items-center gap-3 tab:hidden">
              <BackLink href="/settings" label={tp("backToSettings")} />
              <div className="min-w-0">
                <Eyebrow>{t("title")}</Eyebrow>
                <h1 className="truncate text-heading font-medium">{activeLabel}</h1>
              </div>
            </div>
          ) : (
            <h1 className="sr-only tab:hidden">{t("title")}</h1>
          )}
          <h1 className="hidden text-heading font-medium tab:block">{t("title")}</h1>
        </>
      }
      pills={
        <JumpPills
          items={sections.map((s) => ({ id: s.id, label: s.label }))}
          label={tf("jumpLabel")}
          trailing={adminPill}
          initialId={active ?? undefined}
          onMarkedChange={setMarked}
        />
      }
    >
      {active === null && <div className="tab:hidden">{menu}</div>}

      <SettingsColumns
        sticky
        sideFrom="tab"
        className={cn(active === null && "max-tab:hidden")}
        main={sections.map((s) => (
          <SettingsSection
            key={s.id}
            id={s.id}
            label={s.label}
            className={phoneOnly(s.id === active)}
          >
            {s.node}
          </SettingsSection>
        ))}
        side={
          <>
            <div className="contents max-tab:hidden">
              {side.accounts}
              {side.server}
            </div>
            <div className={cn("contents", phoneOnly(active === "preferences"))}>{side.signIn}</div>
            <div className="contents max-tab:hidden">
              {side.dataChecks}
              <AboutBox key={current.id} label={current.label} about={current.about} />
              {side.version}
            </div>
          </>
        }
      />
    </SettingsFrame>
  );
}

/**
 * "About <section>": the one line for the section being read, and the full explanation behind
 * "More" as a popover over the box, so the side column's height (and its sticky state) never
 * changes. Esc, a click outside or "Less" close it (Esc and "Less" return focus to "More"); it
 * also closes when the box leaves the viewport or another section becomes the one being read
 * (the box is keyed by the section, so it remounts closed).
 */
export function AboutBox({ label, about }: { label: string; about: AboutText }) {
  const tp = useTranslations("SettingsPage");
  const boxRef = React.useRef<HTMLDivElement>(null);
  const moreRef = React.useRef<HTMLButtonElement>(null);
  const lessRef = React.useRef<HTMLButtonElement>(null);
  const popRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [rect, setRect] = React.useState<{ left: number; top: number; width: number } | null>(null);
  const popId = React.useId();
  const headingId = React.useId();
  const title = tp("aboutTitle", { section: label });

  const close = React.useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) moreRef.current?.focus({ preventScroll: true });
  }, []);

  // Follow the box on scroll and resize; keep the popover 8px inside the viewport.
  React.useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const box = boxRef.current?.getBoundingClientRect();
      if (!box) return;
      if (box.bottom < 0 || box.top > window.innerHeight) {
        close(false);
        return;
      }
      const height = popRef.current?.offsetHeight ?? 0;
      const top = Math.max(8, Math.min(box.top, window.innerHeight - height - 8));
      setRect({ left: box.left, top, width: box.width });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, close]);

  React.useEffect(() => {
    if (!open) return;
    lessRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
    };
    const onDown = (event: PointerEvent) => {
      if (!popRef.current?.contains(event.target as Node)) close(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, close]);

  const linkButton =
    "inline-flex min-h-hit min-w-hit shrink-0 cursor-pointer items-center justify-end text-body-sm font-medium underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

  return (
    <div ref={boxRef}>
      <SideBox className="gap-0 py-1.5 tab:py-1.5">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h2 className="truncate text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {title}
          </h2>
          <button
            ref={moreRef}
            type="button"
            aria-expanded={open}
            aria-controls={open ? popId : undefined}
            onClick={() => setOpen(true)}
            className={linkButton}
          >
            {tp("aboutMore")}
          </button>
        </div>
        <p className="truncate pb-2.5 text-body-sm text-muted-foreground">{about.lead}</p>
      </SideBox>
      {open && (
        <div
          ref={popRef}
          id={popId}
          role="dialog"
          aria-labelledby={headingId}
          style={
            rect ? { left: rect.left, top: rect.top, width: rect.width } : { visibility: "hidden" }
          }
          className="fixed z-40 grid gap-2 rounded-box bg-popover p-[1.125rem] pt-1.5 text-popover-foreground shadow-modal"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id={headingId}
              className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
            >
              {title}
            </h2>
            <button ref={lessRef} type="button" onClick={() => close(true)} className={linkButton}>
              {tp("aboutLess")}
            </button>
          </div>
          <p className="text-body-sm">{about.lead}</p>
          {about.items.map((item) => (
            <p key={item.term} className="text-body-sm text-muted-foreground">
              <strong className="font-semibold text-foreground">{item.term}.</strong> {item.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
