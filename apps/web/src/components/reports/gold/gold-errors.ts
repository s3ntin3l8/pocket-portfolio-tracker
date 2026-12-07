import { apiErrorCode } from "@portfolio/api-client";

type GoldT = ((key: string) => string) & { has: (key: string) => boolean };

/** The loans API's error code in plain words (`GoldReport.errors.*`), or the generic message. */
export function goldErrorMessage(err: unknown, t: GoldT): string {
  const code = apiErrorCode(err);
  return code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.generic");
}
