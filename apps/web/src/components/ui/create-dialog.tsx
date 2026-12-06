"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * The create pattern (add a person, add a depot, create a token): a short form in a dialog on
 * desktop and a full-screen page with a back button on phones (`DialogContent`'s own
 * `fullScreenOnMobile` + `mobileHeader`), with Cancel and one primary button in its footer.
 * Success is the caller's: close it and confirm with the save toast (`useSaveToast().done`).
 */
export function CreateDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  onSubmit,
  busy = false,
  submitDisabled = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The primary button, e.g. "Create token". */
  submitLabel: string;
  onSubmit: () => void;
  busy?: boolean;
  submitDisabled?: boolean;
  /** The form's fields. */
  children: React.ReactNode;
}) {
  const t = useTranslations("Common");
  const formId = React.useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        mobileHeader={{ title }}
        aria-describedby={undefined}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={busy || submitDisabled}>
              {busy && <Spinner className="mr-2" />}
              {submitLabel}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 p-4 md:p-6">
          <DialogHeader className="max-md:sr-only">
            <DialogTitle className="pr-8 text-heading font-medium">{title}</DialogTitle>
          </DialogHeader>
          <form
            id={formId}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && !submitDisabled) onSubmit();
            }}
          >
            {children}
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
