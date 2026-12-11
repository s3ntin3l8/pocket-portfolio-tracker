"use client";

import { useEffect, useRef } from "react";
import { Icon, ICONS } from "./icon";
import { BrandLogo } from "./brand-logo";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type MobileSlideKind = "card" | "glyph";

export interface MobileSlideCopy {
  h: string;
  s: string;
  kind: MobileSlideKind;
  bullets: string[];
}

// Glyph path per slide index 1–3 (slide 0 shows the net-worth card instead) —
// verbatim from the design's `mSlides()`; copy itself comes from `next-intl` via props.
const SLIDE_GLYPHS = [
  null,
  ICONS.mobileIntro.holders,
  ICONS.mobileIntro.tax,
  ICONS.mobileIntro.data,
];

const AUTO_ADVANCE_MS = 4600;

export interface MobileIntroCopy {
  skip: string;
  getStarted: string;
  haveAccount: string;
  netWorthLabel: string;
  netWorthValue: string;
  netWorthPill: string;
  slides: MobileSlideCopy[];
}

/** Full-screen branded intro overlay shown first on mobile (`isMobileIntro`), before
 *  the step flow. Flat and neutral (DESIGN.md): the dark ground, raised cards, ink type.
 *  Auto-advances every 4.6s (paused once dismissed); dots, left/right tap zones, Skip and
 *  Get started all dismiss it into the step flow. */
export function MobileIntro({
  copy,
  slide,
  onGoToSlide,
  onEnter,
}: {
  copy: MobileIntroCopy;
  slide: number;
  onGoToSlide: (index: number) => void;
  onEnter: () => void;
}) {
  // Latest callback/slide in a ref so the interval effect only depends on `slide`
  // itself — re-arming (clearInterval + setInterval) exactly on a real slide change,
  // mirroring the design's `armM()`/`goM()`, not on unrelated parent re-renders.
  const onGoToSlideRef = useRef(onGoToSlide);
  useEffect(() => {
    onGoToSlideRef.current = onGoToSlide;
  });

  const tA = useTranslations("A11y");
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    // Auto-advancing slides are motion the user can't pause: with reduced motion they
    // advance only via the dots / tap zones / Get started.
    if (reducedMotion) return;
    const timer = setInterval(() => {
      onGoToSlideRef.current(slide + 1);
    }, AUTO_ADVANCE_MS);
    return () => clearInterval(timer);
  }, [slide, reducedMotion]);

  const slides = copy.slides;
  const cur = slides[slide];
  const curGlyph = SLIDE_GLYPHS[slide];

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-brand-panel px-7 pt-14 pb-8.5 text-white">
      <button
        type="button"
        onClick={() => onGoToSlide(slide - 1)}
        aria-label={tA("previous")}
        className="absolute top-30 bottom-52.5 left-0 z-[2] w-[40%] cursor-pointer border-none bg-transparent"
      />
      <button
        type="button"
        onClick={() => onGoToSlide(slide + 1)}
        aria-label={tA("next")}
        className="absolute top-30 right-0 bottom-52.5 z-[2] w-[40%] cursor-pointer border-none bg-transparent"
      />

      <div className="relative z-[3] flex items-center">
        <BrandLogo />
        <button
          type="button"
          onClick={onEnter}
          className="-mr-3 ml-auto flex min-h-hit cursor-pointer items-center rounded-pill px-3 text-body-sm font-semibold tracking-label text-white/60 uppercase"
        >
          {copy.skip}
        </button>
      </div>

      <div key={`m-${slide}`} className="relative z-1 flex flex-1 flex-col animate-step-fade">
        {cur.kind === "card" && (
          <div className="mt-9.5">
            <div className="rounded-box bg-brand-card p-[1.125rem]">
              <div className="flex items-start justify-between gap-2.5">
                <div>
                  <div className="text-body-sm font-semibold tracking-label text-white/72 uppercase">
                    {copy.netWorthLabel}
                  </div>
                  <div className="tabular mt-1 text-display font-light text-white">
                    {copy.netWorthValue}
                  </div>
                </div>
                <span className="rounded-pill px-2 text-micro font-semibold tracking-label whitespace-nowrap text-white/72 uppercase ring-1 ring-white/45 ring-inset">
                  {copy.netWorthPill}
                </span>
              </div>
              <svg
                viewBox="0 0 70 24"
                width="100%"
                height={34}
                preserveAspectRatio="none"
                className="mt-3.5 block"
                aria-hidden
              >
                <polyline
                  points="0,20 10,16 20,18 30,10 40,13 50,6 60,9 70,2"
                  fill="none"
                  className="stroke-white"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        )}
        {cur.kind === "glyph" && (
          <div className="mt-11 flex">
            <span className="flex size-19.5 items-center justify-center rounded-box bg-brand-card">
              {curGlyph && <Icon d={curGlyph} size={38} strokeWidth={1.9} className="text-white" />}
            </span>
          </div>
        )}
        <div className="mt-auto">
          <h1 className="text-hero font-light">{cur.h}</h1>
          <p className="mt-4 text-body text-white/66">{cur.s}</p>
          <div className="mt-5 flex flex-col gap-2.5">
            {cur.bullets.map((text, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <span className="mt-2 size-1 shrink-0 rounded-pill bg-brand-mint" />
                <span className="text-body-sm text-white/74">{text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="relative z-[3] mt-6.5">
        {/* The dots are 44×44 hit areas (DESIGN.md: every control is at least 44px) with the
            visual dot centred inside, so the dots sit 44px apart (overlapping targets would make
            a tap ambiguous). The negative margins hand back the extra height and keep the first
            dot on the text edge, so the row's vertical footprint is unchanged. */}
        <div className="-my-2.5 mb-2.5 -ml-2.5 flex">
          {slides.map((_, k) => (
            <button
              key={k}
              type="button"
              onClick={() => onGoToSlide(k)}
              aria-label={tA("goToSlide", { n: k + 1 })}
              className="flex size-hit cursor-pointer items-center justify-center rounded-pill"
            >
              <span
                className={cn(
                  "block h-1.75 rounded-pill transition-[width,background-color] duration-250",
                  k === slide ? "w-5.5 bg-brand-mint" : "w-1.75 bg-white/24",
                )}
              />
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onEnter}
            className="flex min-h-hit w-full cursor-pointer items-center justify-center gap-2 rounded-pill bg-mint px-[1.1rem] text-body-sm font-semibold tracking-label text-mint-foreground uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {copy.getStarted}
            <Icon d={ICONS.arrowRight} size={17} strokeWidth={2.2} />
          </button>
          {/* "I already have an account" has no handler in the source design (a dead
              button) — routed to the same dismiss-intro action since there's no
              separate sign-in surface inside onboarding (flagged as ambiguous). */}
          <button
            type="button"
            onClick={onEnter}
            className="min-h-hit w-full cursor-pointer rounded-pill text-body-sm font-semibold tracking-label text-white/82 uppercase"
          >
            {copy.haveAccount}
          </button>
        </div>
      </div>
    </div>
  );
}
