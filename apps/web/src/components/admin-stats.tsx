import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import { getLocale, getTranslations } from "next-intl/server";
import { formatBytes as formatBytesLocale } from "@/lib/utils";
import { Info } from "lucide-react";
import type { AdminStats as AdminStatsData } from "@portfolio/api-client";

/**
 * `/admin/database`: boxes (DESIGN.md "Boxes"). The database box carries its size as the
 * figure and the row estimate under it; the tables box lists every table with its rows and
 * size; object storage gets its own box of figures when it is configured, or a note that it
 * is not used.
 */
export async function AdminStats({ stats }: { stats: AdminStatsData }) {
  const t = await getTranslations("Admin");
  const locale = await getLocale();
  const formatBytes = (bytes: number | null | undefined): string =>
    bytes == null ? "—" : formatBytesLocale(bytes, locale);
  const formatRows = (rows: number | null | undefined): string =>
    rows == null ? "—" : rows.toLocaleString(locale);
  const { db, objectStorage } = stats;
  // The real API has no top-level row-count total (only a per-table breakdown) — sum it
  // here for the design's "Rows (est.)" tile, but only when every table actually reported
  // a count; an empty/partial breakdown (PGlite, or a table whose count failed) should
  // read as "—", not silently undercount toward a misleadingly-precise-looking number.
  const rowsTotal =
    db.tables.length > 0 && db.tables.every((table) => table.rows !== null)
      ? db.tables.reduce((sum, table) => sum + table.rows!, 0)
      : null;

  const storageRows: KvRow[] = [];
  if (objectStorage.configured && !("error" in objectStorage && objectStorage.error)) {
    if (objectStorage.provider)
      storageRows.push({
        key: "provider",
        label: t("statsProviderLabel"),
        value: objectStorage.provider,
      });
    if (objectStorage.objectCount !== undefined)
      storageRows.push({
        key: "count",
        label: t("storageObjectCount"),
        value: objectStorage.objectCount.toLocaleString(locale),
      });
    if (objectStorage.totalBytes !== undefined)
      storageRows.push({
        key: "total",
        label: t("storageTotalBytes"),
        value: formatBytes(objectStorage.totalBytes),
      });
    if (objectStorage.freeBytes !== undefined)
      storageRows.push({
        key: "free",
        label: t("storageFreeBytes"),
        value: formatBytes(objectStorage.freeBytes),
      });
    if (objectStorage.diskTotalBytes !== undefined)
      storageRows.push({
        key: "disk",
        label: t("storageDiskTotal"),
        value: formatBytes(objectStorage.diskTotalBytes),
      });
  }

  return (
    <div className="grid gap-3">
      {/* One box for the database: its size as the box's figure, the row estimate under it
          (DESIGN.md: no row of identical stat cards). */}
      <BentoBox title={t("statsDatabaseSize")}>
        <p className="tabular text-display font-light">
          {db.sizeBytes !== null ? formatBytes(db.sizeBytes) : t("statsSizeUnavailable")}
        </p>
        <KvRows
          rows={[{ key: "rows", label: t("statsRowsEstimate"), value: formatRows(rowsTotal) }]}
        />
      </BentoBox>

      <BentoBox title={t("statsTablesLabel")}>
        {db.tables.length > 0 ? (
          <div>
            <div className="hidden items-center gap-3 pb-2 text-body-sm font-semibold uppercase tracking-label text-muted-foreground md:flex">
              <span className="flex-1">{t("statsColumnTable")}</span>
              <span className="w-[120px] text-right">{t("statsRowsEstimate")}</span>
              <span className="w-[84px] text-right">{t("statsColumnSize")}</span>
            </div>
            {db.tables.map((table) => (
              <div
                key={table.name}
                className="flex items-center gap-3 border-t border-line py-2 max-md:justify-between"
              >
                <span className="min-w-0 break-all text-body font-medium md:flex-1">
                  {table.name}
                </span>
                <span className="tabular text-body-sm text-muted-foreground md:w-[120px] md:text-right">
                  {formatRows(table.rows)}
                </span>
                <span className="tabular text-body-sm text-muted-foreground md:w-[84px] md:text-right">
                  {formatBytes(table.sizeBytes)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            {t("statsTableBreakdownUnavailable")}
          </p>
        )}
      </BentoBox>

      {!objectStorage.configured ? (
        <div className="flex items-start gap-2.5 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-body-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {t("statsObjectStorageNotUsedTitle")}
            </span>{" "}
            — {t("statsObjectStorageNotUsedBody")}
          </p>
        </div>
      ) : (
        <BentoBox title={t("statsObjectStorage")}>
          {"error" in objectStorage && objectStorage.error ? (
            <p role="alert" className="text-body-sm text-destructive">
              {objectStorage.error}
            </p>
          ) : (
            <KvRows rows={storageRows} />
          )}
        </BentoBox>
      )}
    </div>
  );
}
