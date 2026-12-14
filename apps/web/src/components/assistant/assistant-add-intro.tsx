"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DepotName } from "@/components/transactions-table/row-parts";
import { useOpenShellFlow } from "@/components/shell-add";
import { formatDepotLabel, type DepotLabel } from "@/components/assistant/use-depot-directory";

const EXAMPLES = ["example.buy", "example.dividend", "example.sell"] as const;

/**
 * The empty chat when the assistant was opened to record a transaction (the "+" menu's
 * "Describe to the assistant", By hand's link; STRUCTURE-add §E): what it is about, what to do,
 * three examples that only fill the composer (never send), the standing disclosure, and the way
 * back to the form. The plain Assistant button never shows this.
 */
export function AssistantAddIntro({
  depot,
  disclosure,
  attachHint,
  onExample,
  onLeave,
}: {
  /** The depot the chat is about (the hand-off's scope), once known. */
  depot?: DepotLabel;
  disclosure: string;
  /** The "turn on attachments in Settings" line, when it applies. */
  attachHint?: ReactNode;
  /** Put an example in the composer. */
  onExample: (text: string) => void;
  /** Leave the phone page before the form opens over it (unset when docked). */
  onLeave?: () => void;
}) {
  const t = useTranslations("Assistant");
  const tx = useTranslations("Assistant.addIntro");
  const openFlow = useOpenShellFlow();
  return (
    <div className="space-y-3">
      {depot && (
        <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
          {t("addIntro.about")}
          <DepotName
            name={formatDepotLabel(depot)}
            code={depot.code}
            className="font-medium text-foreground"
          />
        </p>
      )}
      <h3 className="text-lg font-medium leading-7">{t("addIntro.title")}</h3>
      <p className="text-body">{t("addIntro.body")}</p>
      <div
        role="group"
        aria-label={t("addIntro.examples")}
        className="grid justify-items-start gap-2"
      >
        {EXAMPLES.map((key) => (
          <Button
            key={key}
            type="button"
            variant="outline"
            size="sm"
            // A sentence to finish, not a command: sentence case, wraps rather than clips.
            className="h-auto max-w-full whitespace-normal py-2.5 text-left text-body font-normal normal-case tracking-normal"
            onClick={() => onExample(tx(key))}
          >
            {tx(key)}
          </Button>
        ))}
      </div>
      <p className="text-body-sm text-muted-foreground">{disclosure}</p>
      {attachHint}
      <p className="text-body-sm">
        {t("addIntro.formLead")}{" "}
        <button
          type="button"
          onClick={() => {
            onLeave?.();
            openFlow("manual");
          }}
          className="inline-flex min-h-hit items-center font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("addIntro.form")}
        </button>
      </p>
    </div>
  );
}
