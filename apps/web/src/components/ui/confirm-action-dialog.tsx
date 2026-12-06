"use client";
import { useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useMediaQuery } from "@/lib/use-media-query";

interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  variant?: "destructive" | "default";
  busy?: boolean;
  /** Disable the confirm button independent of `busy` (e.g. a type-to-confirm gate). */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  /** A chip naming the object the action applies to (a token, a depot), above the sentence. */
  subject?: ReactNode;
  /** Phones (below 760px) get a bottom sheet instead of the centred card. */
  sheetOnMobile?: boolean;
}

/** The phone breakpoint (DESIGN.md Layout): below `tab:`, 760px. */
const PHONE_QUERY = "(width < 47.5rem)";

function SubjectChip({ children }: { children: ReactNode }) {
  return (
    <span
      data-slot="confirm-subject"
      className="inline-flex min-h-8 max-w-full items-center self-start justify-self-start rounded-pill px-3 text-body-sm font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  variant = "destructive",
  busy,
  confirmDisabled,
  onConfirm,
  children,
  subject,
  sheetOnMobile = false,
}: ConfirmActionDialogProps) {
  const t = useTranslations("Common");
  const isPhone = useMediaQuery(PHONE_QUERY);
  const descriptionId = useId();

  const buttons = (
    <>
      <Button variant="outline" onClick={() => onOpenChange(false)}>
        {t("cancel")}
      </Button>
      <Button variant={variant} onClick={onConfirm} disabled={busy || confirmDisabled}>
        {busy && <Spinner className="mr-2" />}
        {confirmLabel ?? t("confirm")}
      </Button>
    </>
  );

  if (sheetOnMobile && isPhone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent aria-describedby={descriptionId}>
          <div className="grid gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <SheetTitle className="pr-14 text-heading font-medium">{title}</SheetTitle>
            {subject && <SubjectChip>{subject}</SubjectChip>}
            <div id={descriptionId} className="text-body text-muted-foreground">
              {description}
            </div>
            {children}
            <div className="grid gap-2 [&>button]:w-full">{buttons}</div>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A confirm is a blocking yes/no, not a task — it stays a small centered card at
          every width instead of taking over the mobile screen. */}
      <DialogContent fullScreenOnMobile={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {subject && <SubjectChip>{subject}</SubjectChip>}
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{buttons}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
