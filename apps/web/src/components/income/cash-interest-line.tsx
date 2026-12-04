import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows } from "@/components/insights/kv-rows";

/**
 * Cash-interest subtotal: a box (DESIGN.md "Boxes") headed by its label, with the three
 * figures (YTD, TTM, lifetime) as rows divided by a 1px line.
 *
 * Pure/presentational: no `useTranslations` — the caller passes already-translated
 * labels and pre-formatted money strings, so this renders identically wherever it's
 * used and needs no i18n provider in tests.
 */
export function CashInterestLine({
  label,
  ytdLabel,
  ttmLabel,
  lifetimeLabel,
  ytd,
  ttm,
  lifetime,
}: {
  label: string;
  ytdLabel: string;
  ttmLabel: string;
  lifetimeLabel: string;
  ytd: string;
  ttm: string;
  lifetime: string;
}) {
  return (
    <BentoBox title={label}>
      <KvRows
        rows={[
          { key: "ytd", label: ytdLabel, value: ytd },
          { key: "ttm", label: ttmLabel, value: ttm },
          { key: "lifetime", label: lifetimeLabel, value: lifetime },
        ]}
      />
    </BentoBox>
  );
}
