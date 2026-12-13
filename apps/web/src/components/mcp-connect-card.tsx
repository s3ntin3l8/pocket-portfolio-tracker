"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { copyToClipboard } from "@/lib/copy";
import { useTimeout } from "@/lib/use-timeout";

const URL_PLACEHOLDER = "<your-pocket-api-url>";
const TOKEN_PLACEHOLDER = "<token>";
const ENDPOINT = `${URL_PLACEHOLDER}/mcp`;
const HEADER = `Authorization: Bearer ${TOKEN_PLACEHOLDER}`;

const CLAUDE_CODE = `claude mcp add --transport http pocket ${ENDPOINT} --header "${HEADER}"`;
const CLAUDE_DESKTOP = JSON.stringify(
  {
    mcpServers: {
      pocket: { command: "npx", args: ["-y", "mcp-remote@0.14.3", ENDPOINT, "--header", HEADER] },
    },
  },
  null,
  2,
);

function Snippet({ label, text }: { label: string; text: string }) {
  const t = useTranslations("Settings");
  const [copied, setCopied] = useState(false);
  // Restarts on a repeat copy and is dropped on unmount (see useTimeout).
  const revertCopied = useTimeout();
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="text-body-sm text-muted-foreground">{label}</p>
        <button
          type="button"
          onClick={async () => {
            if (await copyToClipboard(text)) {
              setCopied(true);
              revertCopied.schedule(() => setCopied(false), 1500);
            }
          }}
          className="inline-flex min-h-hit items-center gap-1.5 rounded-pill px-3 text-body-sm font-semibold uppercase tracking-label text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? t("tokensCopied") : t("tokensCopy")}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-tile bg-muted p-3 text-body-sm">
        <code>{text}</code>
      </pre>
    </div>
  );
}

/**
 * "Connect an AI assistant": copy-paste setup for the read-only MCP endpoint. The token is
 * created in the access-tokens card above (read-only is enough); the API address is the
 * public one, which the web app can't know, so it stays a placeholder.
 */
export function McpConnectCard() {
  const t = useTranslations("Settings");
  return (
    // min-w-0: the dialog body is a grid, and the snippets' long lines scroll inside their block.
    <div className="min-w-0 space-y-4">
      <p className="text-body-sm text-muted-foreground">{t("mcpHint")}</p>
      <Snippet label={t("mcpClaudeCode")} text={CLAUDE_CODE} />
      <Snippet label={t("mcpClaudeDesktop")} text={CLAUDE_DESKTOP} />
      <p className="text-body-sm text-muted-foreground">{t("mcpPlaceholders")}</p>
    </div>
  );
}

/**
 * The closing row of Access tokens: "Connect an AI assistant" with "Set up", which opens the
 * copy-paste setup above in a dialog (full screen on phones).
 */
export function McpConnectRow() {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-hit items-center justify-between gap-4 border-t border-line pt-2.5">
      <div className="flex min-w-0 items-start gap-3">
        <Link2 className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="text-body font-medium">{t("mcpTitle")}</p>
          <p className="text-body-sm text-muted-foreground">{tp("mcpSub")}</p>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {tp("mcpSetUp")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="md"
          mobileHeader={{ title: t("mcpTitle") }}
          aria-describedby={undefined}
        >
          <div className="grid gap-4 p-4 md:p-6">
            <DialogHeader className="max-md:sr-only">
              <DialogTitle className="pr-8 text-heading font-medium">{t("mcpTitle")}</DialogTitle>
            </DialogHeader>
            <McpConnectCard />
            <Button type="button" onClick={() => setOpen(false)} className="w-full">
              {t("tokensDone")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
