"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { ReportFrame } from "@/components/reports/frame/report-frame";

/** Income route error boundary — keeps the app shell and the report frame mounted; `reset()`
 *  retries the segment. */
export default function IncomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("Error");
  const ti = useTranslations("Income");

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ReportFrame title={ti("title")} subtitle={ti("subtitle")}>
      <ErrorState
        icon={AlertTriangle}
        tone="warn"
        eyebrow="500"
        title={t("title")}
        body={t("body")}
        code={error.digest ? `REF · ${error.digest}` : undefined}
        primary={<Button onClick={reset}>{t("retry")}</Button>}
      />
    </ReportFrame>
  );
}
