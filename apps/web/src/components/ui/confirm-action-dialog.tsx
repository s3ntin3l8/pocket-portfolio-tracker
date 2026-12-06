"use client";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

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
  /** Phones (below `md`) get a bottom sheet instead of the centred card. */
  sheetOnMobile?: boolean;
}

/**
 * `sheetOnMobile`: below `md` the same dialog becomes a bottom sheet, by CSS on one tree (a
 * breakpoint must never swap the overlay's component tree, which would remount it and drop what
 * the user typed): pinned to the bottom edge, full width, top corners only, rising in with the
 * full-screen dialogs' `page-in` motion.
 */
const PHONE_SHEET = [
  "max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:left-0 max-md:w-full max-md:max-w-none",
  "max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0",
  "max-md:max-h-[90dvh] max-md:pb-[max(1.5rem,env(safe-area-inset-bottom))]",
  "max-md:data-[state=open]:animate-page-in max-md:data-[state=closed]:animate-page-out",
].join(" ");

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A confirm is a blocking yes/no, not a task — it stays a small centered card at
          every width instead of taking over the mobile screen. */}
      <DialogContent fullScreenOnMobile={false} className={sheetOnMobile ? PHONE_SHEET : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {subject && <SubjectChip>{subject}</SubjectChip>}
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter className={sheetOnMobile ? "max-md:[&>button]:w-full" : undefined}>
          {buttons}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
