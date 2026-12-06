import type { AccountHolder } from "@portfolio/api-client";

/** A sync time as "28 Nov" (or "28 Nov 2025" when not this year). */
export function formatSyncDate(
  iso: string | null,
  locale: string,
  now = new Date(),
): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const sameYear = d.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
}

/** The message key of a holder type ("Myself", "Child", "Other"), in `PortfolioForm`. */
export function holderTypeKey(type: AccountHolder["type"]) {
  return type === "child"
    ? "holderTypeChild"
    : type === "other"
      ? "holderTypeOther"
      : "holderTypeSelf";
}
