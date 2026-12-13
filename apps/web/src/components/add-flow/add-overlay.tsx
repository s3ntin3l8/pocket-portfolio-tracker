"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DIALOG_SAFE_SIDES,
  DIALOG_SAFE_TOP,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { SheetFooterChromeContext, SheetFooterContext } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { ADD_FLOWS, AddShellProvider, type AddFlow } from "./slots";

/**
 * The "+" overlay (STRUCTURE-add §A, A1): a right-hand panel over a light scrim from `tab:`
 * (`DialogContent placement="panel"` owns the widths), full screen below it. Top to bottom:
 * the pill row Import / By hand / Event and the close button; the title and one true line
 * (`AddHeaderLine`); the body, which scrolls on its own, with the side column beside it from
 * 1400px (`AddSideColumn`); the footer inside the panel (`AddFooter`, plus the submit button a
 * body portals through `useSheetFooter()`).
 *
 * Presentational: the host (`add-transaction-menu.tsx`) owns the open state, `?add=` and focus.
 */
// Closed key maps rather than template literals, so every key is checked at compile time.
const PILL = { import: "pill.import", manual: "pill.manual", event: "pill.event" } as const;
const TITLE = { import: "title.import", manual: "title.manual", event: "title.event" } as const;
const LINE = { import: "line.import", manual: "line.manual", event: "line.event" } as const;

export function AddOverlay({
  flow,
  onFlowChange,
  onClose,
  dismissible = true,
  onCloseAutoFocus,
  children,
}: {
  flow: AddFlow;
  onFlowChange: (flow: AddFlow) => void;
  onClose: () => void;
  /** `false` keeps Escape and an outside click from closing it (an import in progress); the
   *  × and Cancel still close. */
  dismissible?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}) {
  const t = useTranslations("AddFlow");
  const tA = useTranslations("A11y");
  const [sideEl, setSideEl] = useState<HTMLElement | null>(null);
  const [footerEl, setFooterEl] = useState<HTMLElement | null>(null);
  const [submitEl, setSubmitEl] = useState<HTMLDivElement | null>(null);
  const [lineEl, setLineEl] = useState<HTMLElement | null>(null);
  const [sideCount, setSideCount] = useState(0);
  const registerSide = useCallback(() => {
    setSideCount((n) => n + 1);
    return () => setSideCount((n) => n - 1);
  }, []);
  const hasSide = sideCount > 0;

  const shell = useMemo(
    () => ({
      flow,
      switchFlow: onFlowChange,
      close: onClose,
      sideEl,
      footerEl,
      lineEl,
      registerSide,
    }),
    [flow, onFlowChange, onClose, sideEl, footerEl, lineEl, registerSide],
  );

  return (
    <DialogContent
      placement="panel"
      hideClose
      aria-describedby="add-overlay-line"
      onEscapeKeyDown={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      className={cn(
        "flex flex-col gap-0 overflow-hidden p-0",
        DIALOG_SAFE_TOP.tab,
        DIALOG_SAFE_SIDES,
      )}
    >
      <AddShellProvider value={shell}>
        <SheetFooterChromeContext.Provider value={true}>
          <SheetFooterContext.Provider value={submitEl}>
            <div className="flex shrink-0 items-center gap-3 pb-1 pl-3.5 pr-2.5 pt-2 tab:pl-6 tab:pr-3 tab:pt-3">
              <ToggleGroup
                value={flow}
                onValueChange={onFlowChange}
                aria-label={t("pills")}
                className="max-tab:flex max-tab:flex-1"
              >
                {ADD_FLOWS.map((f) => (
                  <ToggleGroupItem key={f} value={f} className="max-tab:flex-1 tab:px-4">
                    {t(PILL[f])}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="flex-1 max-tab:hidden" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={tA("close")}
                onClick={onClose}
                className="shrink-0 rounded-pill bg-muted"
              >
                <X className="size-[18px]" strokeWidth={2} />
              </Button>
            </div>

            <div className="grid shrink-0 gap-0.5 border-b border-border px-3.5 pb-3 pt-2 tab:px-6 tab:pb-3.5">
              <DialogTitle className="text-lg font-medium leading-7 tracking-normal tab:text-xl">
                {t(TITLE[flow])}
              </DialogTitle>
              {/* The default line shows until a body portals its own into the slot next to
                  it. */}
              <DialogDescription
                id="add-overlay-line"
                className="truncate text-body-sm text-muted-foreground [&:has(>[data-add-line]:not(:empty))>[data-add-default]]:hidden"
              >
                <span data-add-default>{t(LINE[flow])}</span>
                <span data-add-line ref={setLineEl} className="contents" />
              </DialogDescription>
            </div>

            <div
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain",
                hasSide &&
                  "min-[1400px]:grid min-[1400px]:grid-cols-[minmax(0,1fr)_18rem] min-[1400px]:overflow-hidden",
              )}
            >
              <div
                data-add-body
                className={cn(
                  "px-3.5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 tab:px-6 tab:pt-[1.1rem]",
                  hasSide &&
                    "min-[1400px]:min-h-0 min-[1400px]:overflow-y-auto min-[1400px]:overscroll-contain",
                )}
              >
                {children}
              </div>
              <aside
                ref={setSideEl}
                data-add-side
                className={cn(
                  "hidden",
                  // Below 1400px: in the scrolling flow, after the body. From 1400px: a column.
                  hasSide &&
                    "flex flex-col gap-4 px-3.5 pb-6 tab:px-6 min-[1400px]:min-h-0 min-[1400px]:flex-col min-[1400px]:gap-4 min-[1400px]:overflow-y-auto min-[1400px]:overscroll-contain min-[1400px]:border-l min-[1400px]:border-border min-[1400px]:bg-muted min-[1400px]:px-5 min-[1400px]:py-[1.1rem]",
                )}
              />
            </div>

            {/* Inside the panel, always visible. On phones the × is Cancel, so the bar
                collapses when neither slot holds anything. */}
            <div
              data-add-footer
              className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-border bg-card px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] tab:px-6 tab:py-3 max-tab:[&:not(:has(>div>*))]:hidden tab:[&>[data-add-submit]>*]:w-auto"
            >
              <div ref={setFooterEl} className="contents" />
              <Button type="button" variant="outline" onClick={onClose} className="max-tab:hidden">
                {t("cancel")}
              </Button>
              <div ref={setSubmitEl} data-add-submit className="contents" />
            </div>
          </SheetFooterContext.Provider>
        </SheetFooterChromeContext.Provider>
      </AddShellProvider>
    </DialogContent>
  );
}
