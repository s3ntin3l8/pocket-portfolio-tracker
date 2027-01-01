"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import type { TrConnection } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TrConnectFlow } from "@/components/tr-connect-flow";
import { useApiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { trRenewState } from "@/lib/tr-renew";
import { refreshWithShallowUrlParams } from "@/lib/url-state";

/**
 * Holdings-page notice that the Trade Republic sync stopped because the login expired (or
 * the last sync failed), with a one-tap Renew. Renders nothing for a working, absent or
 * mid-pairing connection. The renew itself is `TrConnectFlow`'s: it reuses the saved
 * credentials, so the user only confirms in the Trade Republic app.
 *
 * Three looks, one behaviour: `banner` (a full-width notice), `row` (a row of the Holdings
 * "Needs attention" box) and `strip` (the phone's alert strip at the top of the page). Neutral
 * surfaces only: colour is reserved for gains and the depot code (DESIGN.md "The Two Jobs Rule").
 */
export function TrConnectionBanner({
  connection,
  variant = "banner",
  className,
}: {
  connection: TrConnection | null;
  variant?: "banner" | "row" | "strip";
  className?: string;
}) {
  const t = useTranslations("TradeRepublic");
  const api = useApiClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const flowConnection = trRenewState(connection);
  if (!connection || !flowConnection || !connection.portfolioId) return null;

  const showExpiredCopy = connection.status !== "error";

  // The flow reports every change: an approval, but also a cancelled renew. Only a connection
  // that is actually `connected` again closes the dialog and syncs; anything else just
  // refreshes so the banner reflects the server's state.
  const changed = () => {
    void api
      .getTrConnection()
      .then((latest) => {
        if (latest.status === "connected") {
          setOpen(false);
          void api.syncTr().catch(() => undefined);
        }
      })
      .catch(() => undefined)
      .finally(() => refreshWithShallowUrlParams(router));
  };

  return (
    <>
      <div
        role="status"
        className={cn(
          variant === "row"
            ? "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2"
            : "flex items-center gap-3 rounded-box bg-card py-2 pl-4 pr-2 shadow-[inset_0_0_0_1px_var(--line-strong)]",
          variant === "banner" && "flex-wrap",
          className,
        )}
      >
        {variant === "banner" && <AlertTriangle className="size-4 shrink-0" aria-hidden />}
        <span className={cn("min-w-0 flex-1", variant === "row" ? "text-body" : "text-body-sm")}>
          <span className={cn("font-semibold", variant === "row" && "block")}>
            {showExpiredCopy ? t("banner.expired.title") : t("banner.error.title")}
          </span>{" "}
          <span className={cn(variant === "row" && "block text-body-sm text-muted-foreground")}>
            {showExpiredCopy ? t("banner.expired.body") : t("banner.error.body")}
          </span>
        </span>
        <Button type="button" size="sm" className="shrink-0" onClick={() => setOpen(true)}>
          {t("banner.action")}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("banner.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {showExpiredCopy ? t("renewHint") : t("banner.dialogHintError")}
            </DialogDescription>
          </DialogHeader>
          <TrConnectFlow
            client={api}
            portfolioId={connection.portfolioId}
            cashCounted
            initial={flowConnection}
            compact
            onChanged={changed}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
