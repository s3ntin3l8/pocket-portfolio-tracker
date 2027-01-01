"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, Check, ChevronDown, ChevronUp, XCircle } from "lucide-react";
import type {
  AdminStats,
  AdminStorageResponse,
  ApiClient,
  StorageSettingsUpdate,
} from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useSaveToast } from "@/components/ui/save-toast";
import { Field } from "@/components/admin-storage/field";
import { SecretCell } from "@/components/admin-storage/secret-cell";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import type { AdminFormat } from "./format";
import { SourceTag } from "./bits";

/** The slice of the API client this section needs (injectable for tests). */
export type AdminStorageSectionClient = Pick<
  ApiClient,
  | "updateAdminStorageProviders"
  | "setAdminStorageS3Secret"
  | "clearAdminStorageS3Secret"
  | "testAdminStorageProvider"
>;

/** Tables shown before "Show all". */
export const TABLES_SHOWN = 8;

/** The storage disk split into Pocket's files, everything else on it, and what is free. */
export function diskSplit(stats: AdminStats["objectStorage"]) {
  if (!stats.configured || stats.diskTotalBytes == null || stats.freeBytes == null) return null;
  const total = stats.diskTotalBytes;
  const free = stats.freeBytes;
  const pocket = Math.min(stats.totalBytes ?? 0, Math.max(0, total - free));
  const other = Math.max(0, total - free - pocket);
  return { total, free, pocket, other };
}

/** Rows (est.) over all tables, or null when any table did not report a count. */
export function rowsTotal(tables: AdminStats["db"]["tables"]) {
  return tables.length > 0 && tables.every((t) => t.rows !== null)
    ? tables.reduce((n, t) => n + t.rows!, 0)
    : null;
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-body-sm text-muted-foreground">{label}</div>
      <div className="tabular text-heading font-light">{value}</div>
      {sub && <div className="text-body-sm text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** "Where the space goes": database, disk, object storage and the table sizes. */
function Usage({ stats, fmt }: { stats: AdminStats; fmt: AdminFormat }) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const [allTables, setAllTables] = React.useState(false);
  const tablesId = React.useId();
  const { db, objectStorage: os } = stats;
  const split = diskSplit(os);
  const tables = [...db.tables].sort((a, b) => (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1));
  const firstTables = tables.slice(0, TABLES_SHOWN);
  const moreTables = tables.slice(TABLES_SHOWN);
  const largest = tables[0]?.sizeBytes ?? 0;
  const total = rowsTotal(db.tables);
  const pct = (n: number) => (split ? `${(n / split.total) * 100}%` : "0%");
  // Both halves of the split table share one colgroup and a fixed layout from `tab` up, so the
  // rows behind Show all keep the first table's column widths; the bar column is 0 wide on
  // phones, where its cells are hidden, and takes the remaining space from `tab` up. On phones
  // the closed table stays auto so its resting column split is unchanged from before the split;
  // opening Show all switches both halves to fixed so they still line up at phone widths.
  const tableClass = allTables
    ? "w-full table-fixed text-body-sm"
    : "w-full tab:table-fixed text-body-sm";
  const tableCols = (
    <colgroup>
      <col className="tab:w-[22rem]" />
      <col className="tab:w-32" />
      <col className="tab:w-24" />
      <col className="w-0 tab:w-auto" />
    </colgroup>
  );
  const renderRow = (table: (typeof tables)[number]) => (
    <tr key={table.name} className="border-t border-line">
      <th scope="row" className="break-all py-2.5 pr-3 text-left text-body font-semibold">
        {table.name}
      </th>
      <td className="tabular py-2.5 pr-3 text-right text-muted-foreground">
        {fmt.count(table.rows)}
      </td>
      <td className="tabular py-2.5 pr-3 text-right">{fmt.bytes(table.sizeBytes)}</td>
      <td aria-hidden className="hidden py-2.5 tab:table-cell">
        <span className="block h-1 w-full max-w-48 overflow-hidden rounded-pill bg-muted">
          <span
            className="block h-full min-w-0.5 rounded-pill bg-foreground/70"
            style={{
              width: largest ? `${((table.sizeBytes ?? 0) / largest) * 100}%` : 0,
            }}
          />
        </span>
      </td>
    </tr>
  );

  return (
    <BentoBox title={t("storageTitle")} wrapTitle>
      <p className="-mt-2 text-body text-muted-foreground">
        <span className="font-medium text-foreground">{t("storageLead")}</span>
        {" · "}
        {t("storageLeadHint")}
      </p>
      <div className="grid gap-4 tab:grid-cols-2 desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2.2fr)] desk:items-start">
        <Figure
          label={ta("statsDatabaseSize")}
          value={db.sizeBytes !== null ? fmt.bytes(db.sizeBytes) : ta("statsSizeUnavailable")}
          sub={`${ta("statsRowsEstimate")} ${fmt.count(total)}`}
        />
        {split && (
          <>
            <Figure
              label={ta("storageFreeBytes")}
              value={fmt.bytes(split.free)}
              sub={t("storageDiskOf", { total: fmt.bytes(split.total) })}
            />
            <div className="grid gap-2 tab:col-span-2 desk:col-span-1">
              <div
                role="img"
                aria-label={t("storageDiskLabel", {
                  pocket: fmt.bytes(split.pocket),
                  other: fmt.bytes(split.other),
                  free: fmt.bytes(split.free),
                })}
                className="flex h-2.5 overflow-hidden rounded-pill bg-muted shadow-[inset_0_0_0_1px_var(--line)]"
              >
                <span className="min-w-1 bg-foreground" style={{ width: pct(split.pocket) }} />
                <span className="bg-muted-foreground/60" style={{ width: pct(split.other) }} />
              </div>
              <div
                aria-hidden
                className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs bg-foreground" />
                  {t("storagePocketFiles", { size: fmt.bytes(split.pocket) })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs bg-muted-foreground/60" />
                  {t("storageOtherData", { size: fmt.bytes(split.other) })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs shadow-[inset_0_0_0_1px_var(--line-strong)]" />
                  {t("storageFree", { size: fmt.bytes(split.free) })}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="border-t border-line pt-3">
        {!os.configured ? (
          <p className="text-body-sm text-muted-foreground">
            <span className="font-medium text-foreground">{ta("statsObjectStorage")}</span> ·{" "}
            {t("storageNotUsed")}
          </p>
        ) : os.error ? (
          <p role="alert" className="text-body-sm text-destructive">
            {ta("statsObjectStorage")}: {os.error}
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-3 tab:grid-cols-4">
            {(
              [
                [ta("statsObjectStorage"), os.provider],
                [
                  ta("storageObjectCount"),
                  os.objectCount != null ? fmt.count(os.objectCount) : null,
                ],
                [ta("storageTotalBytes"), os.totalBytes != null ? fmt.bytes(os.totalBytes) : null],
                [
                  ta("storageDiskTotal"),
                  os.diskTotalBytes != null ? fmt.bytes(os.diskTotalBytes) : null,
                ],
              ] as const
            )
              .filter(([, v]) => v != null)
              .map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-body-sm text-muted-foreground">{label}</dt>
                  <dd className="truncate text-body font-semibold">{value}</dd>
                </div>
              ))}
          </dl>
        )}
      </div>

      <div className="grid gap-2 border-t border-line pt-3">
        <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
          <span className="font-semibold uppercase tracking-label text-muted-foreground">
            {ta("statsTablesLabel")}
          </span>
          {tables.length > 0 && (
            <span className="text-muted-foreground">
              {t("storageTablesCount", { count: tables.length })}
            </span>
          )}
        </h3>
        {tables.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">
            {ta("statsTableBreakdownUnavailable")}
          </p>
        ) : (
          // One block holds both halves, so the grid gap cannot split the table's rows in two.
          <div>
            <table className={tableClass}>
              {tableCols}
              <thead className="max-tab:sr-only">
                <tr className="text-left text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-semibold tab:w-[22rem]">
                    {ta("statsColumnTable")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold tab:w-32">
                    {ta("statsRowsEstimate")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold tab:w-24">
                    {ta("statsColumnSize")}
                  </th>
                  <th scope="col" className="hidden py-2 tab:table-cell">
                    <span className="sr-only">{ta("statsColumnSize")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>{firstTables.map(renderRow)}</tbody>
            </table>
            {moreTables.length > 0 && (
              <Collapsible open={allTables} id={tablesId}>
                <table className={tableClass}>
                  {tableCols}
                  {/* The split table repeats the headers invisibly so its cells keep their column names. */}
                  <thead className="sr-only">
                    <tr className="text-left text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
                      <th scope="col" className="py-2 pr-3 font-semibold tab:w-[22rem]">
                        {ta("statsColumnTable")}
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-semibold tab:w-32">
                        {ta("statsRowsEstimate")}
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-semibold tab:w-24">
                        {ta("statsColumnSize")}
                      </th>
                      <th scope="col" className="hidden py-2 tab:table-cell">
                        <span className="sr-only">{ta("statsColumnSize")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>{moreTables.map(renderRow)}</tbody>
                </table>
              </Collapsible>
            )}
          </div>
        )}
        {moreTables.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start"
            aria-expanded={allTables}
            aria-controls={tablesId}
            onClick={() => setAllTables((v) => !v)}
          >
            {allTables ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            {allTables
              ? t("storageShowFewerTables")
              : t("storageShowAllTables", { count: tables.length })}
          </Button>
        )}
      </div>
    </BentoBox>
  );
}

type Provider = "s3" | "folder";

/**
 * "Where files are kept": a form (Save settings / Cancel, Test connection), not auto-saved — it
 * must be valid as a whole. The S3 secret has its own editor (write-only, saved on its own).
 */
function StorageForm({
  client,
  initial,
}: {
  client: AdminStorageSectionClient;
  initial: AdminStorageResponse;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const toast = useSaveToast();
  const [saved, setSaved] = React.useState(initial);
  const [provider, setProvider] = React.useState<Provider>(initial.activeProvider);
  const [s3, setS3] = React.useState(initial.s3);
  const [folder, setFolder] = React.useState(initial.folder);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [test, setTest] = React.useState<{
    state: "testing" | "ok" | "failed";
    error?: string;
  } | null>(null);
  const providerLabel = React.useId();

  const dirty =
    provider !== saved.activeProvider ||
    folder.path !== saved.folder.path ||
    (
      ["endpoint", "region", "bucket", "accessKeyId", "forcePathStyle", "signedUrlTtl"] as const
    ).some((k) => s3[k] !== saved.s3[k]);

  const reset = () => {
    setProvider(saved.activeProvider);
    setS3(saved.s3);
    setFolder(saved.folder);
    setError(false);
  };

  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      const patch: StorageSettingsUpdate = {
        activeProvider: provider,
        s3Endpoint: s3.endpoint || null,
        s3Region: s3.region || null,
        s3Bucket: s3.bucket || null,
        s3AccessKeyId: s3.accessKeyId || null,
        s3ForcePathStyle: s3.forcePathStyle,
        s3SignedUrlTtl: s3.signedUrlTtl,
        folderPath: folder.path || null,
      };
      const res = await client.updateAdminStorageProviders(patch);
      setSaved(res);
      setProvider(res.activeProvider);
      setS3(res.s3);
      setFolder(res.folder);
      toast.done(t("storageSaved"));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    setTest({ state: "testing" });
    try {
      const res = await client.testAdminStorageProvider();
      setTest(res.ok ? { state: "ok" } : { state: "failed", error: res.error });
    } catch (err) {
      setTest({ state: "failed", error: err instanceof Error ? err.message : String(err) });
    }
  };

  const options: { value: Provider; label: string }[] = [
    { value: "s3", label: ta("storageS3") },
    { value: "folder", label: ta("storageFolder") },
  ];

  return (
    <BentoBox title={t("storageFormTitle")} wrapTitle>
      <p className="-mt-2 text-body-sm text-muted-foreground tab:hidden">{t("storageFormHint")}</p>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-1.5">
          <div className="flex items-center gap-1.5">
            <span id={providerLabel} className="text-body-sm text-muted-foreground">
              {ta("storageProvider")}
            </span>
            <SourceTag source={saved.activeProviderSource} />
          </div>
          <ToggleGroup
            aria-labelledby={providerLabel}
            value={provider}
            onValueChange={setProvider}
            className="grid max-w-[40rem] grid-cols-2"
          >
            {options.map((o) => (
              <ToggleGroupItem key={o.value} value={o.value}>
                {o.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {provider === "folder" ? (
          <div className="grid gap-3 desk:grid-cols-4">
            <div className="desk:col-span-2">
              <Field
                label={ta("storageFolderPath")}
                value={folder.path}
                placeholder={ta("storageFolderPathPlaceholder")}
                source={folder.pathSource}
                tabular
                onChange={(v) => setFolder((p) => ({ ...p, path: v, pathSource: "db" }))}
              />
            </div>
          </div>
        ) : (
          <div className="grid gap-3 tab:grid-cols-2 desk:grid-cols-4">
            <div className="tab:col-span-2">
              <Field
                label={ta("storageEndpoint")}
                value={s3.endpoint}
                placeholder={ta("storageEndpointPlaceholder")}
                source={s3.endpointSource}
                onChange={(v) => setS3((p) => ({ ...p, endpoint: v, endpointSource: "db" }))}
              />
            </div>
            <Field
              label={ta("storageRegion")}
              value={s3.region}
              source={s3.regionSource}
              onChange={(v) => setS3((p) => ({ ...p, region: v, regionSource: "db" }))}
            />
            <Field
              label={ta("storageBucket")}
              value={s3.bucket}
              source={s3.bucketSource}
              onChange={(v) => setS3((p) => ({ ...p, bucket: v, bucketSource: "db" }))}
            />
            <div className="tab:col-span-2">
              <Field
                label={ta("storageAccessKeyId")}
                value={s3.accessKeyId}
                source={s3.accessKeyIdSource}
                tabular
                onChange={(v) => setS3((p) => ({ ...p, accessKeyId: v, accessKeyIdSource: "db" }))}
              />
            </div>
            <div className="tab:col-span-2">
              <SecretCell
                encryptionEnabled={initial.encryptionEnabled}
                hasSecret={s3.hasSecret}
                secretHint={s3.secretHint}
                secretSource={s3.secretSource}
                onSet={async (body) => {
                  const res = await client.setAdminStorageS3Secret(body);
                  setS3((p) => ({
                    ...p,
                    hasSecret: res.s3.hasSecret,
                    secretHint: res.s3.secretHint,
                    secretSource: res.s3.secretSource,
                  }));
                  // Cancel puts back the saved values: the secret is saved already.
                  setSaved((p) => ({
                    ...p,
                    secretDecryptFailed: res.secretDecryptFailed,
                    s3: {
                      ...p.s3,
                      hasSecret: res.s3.hasSecret,
                      secretHint: res.s3.secretHint,
                      secretSource: res.s3.secretSource,
                    },
                  }));
                }}
                onClear={async () => {
                  const res = await client.clearAdminStorageS3Secret();
                  setS3((p) => ({
                    ...p,
                    hasSecret: res.s3.hasSecret,
                    secretHint: res.s3.secretHint,
                    secretSource: res.s3.secretSource,
                  }));
                  // Cancel puts back the saved values: the secret is saved already.
                  setSaved((p) => ({
                    ...p,
                    secretDecryptFailed: res.secretDecryptFailed,
                    s3: {
                      ...p.s3,
                      hasSecret: res.s3.hasSecret,
                      secretHint: res.s3.secretHint,
                      secretSource: res.s3.secretSource,
                    },
                  }));
                }}
              />
              {saved.secretDecryptFailed && (
                <p className="mt-2 flex items-start gap-1.5 text-body-sm font-medium text-foreground">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {ta("storageSecretUnreadable")}
                </p>
              )}
            </div>
            <div className="flex items-start justify-between gap-3 tab:col-span-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-body-sm">
                  <span>{ta("storageForcePathStyle")}</span>
                  <SourceTag source={s3.forcePathStyleSource} />
                </div>
                <p className="text-body-sm text-muted-foreground">{t("storagePathStyleHint")}</p>
              </div>
              <Switch
                aria-label={ta("storageForcePathStyle")}
                checked={s3.forcePathStyle}
                onCheckedChange={(v) =>
                  setS3((p) => ({ ...p, forcePathStyle: v, forcePathStyleSource: "db" }))
                }
              />
            </div>
            <div className="tab:col-span-2">
              <Field
                label={ta("storageSignedUrlTtl")}
                value={String(s3.signedUrlTtl)}
                source={s3.signedUrlTtlSource}
                type="number"
                onChange={(v) =>
                  setS3((p) => ({
                    ...p,
                    signedUrlTtl: parseInt(v, 10) || 3600,
                    signedUrlTtlSource: "db",
                  }))
                }
              />
            </div>
          </div>
        )}

        {!initial.encryptionEnabled && provider === "s3" && (
          <p className="text-body-sm text-muted-foreground">{ta("storageEncryptionRequired")}</p>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => void runTest()}
            disabled={test?.state === "testing"}
          >
            {test?.state === "testing" && <Spinner size="sm" />}
            {test?.state === "testing" ? ta("storageTesting") : ta("storageTestConnection")}
          </Button>
          <span role="status" className="min-w-0 text-body-sm">
            {test?.state === "ok" && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Check className="size-4" aria-hidden />
                {ta("storageTestOk")}
              </span>
            )}
            {test?.state === "failed" && (
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <XCircle className="size-4" aria-hidden />
                {ta("storageTestFailed")}
                {test.error && <span className="break-all">{test.error}</span>}
              </span>
            )}
          </span>
          <span className="flex-1" />
          {dirty && (
            <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
              {t("storageCancel")}
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {busy && <Spinner size="sm" />}
            {busy ? ta("saving") : ta("storageSave")}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-body-sm text-destructive">
            {ta("updateError")}
          </p>
        )}
        <p className="text-body-sm text-muted-foreground tab:hidden">{t("storageAboutBody3")}</p>
      </form>
    </BentoBox>
  );
}

/**
 * Storage & database: the usage (full width) and "Where files are kept" (main) with "About file
 * storage" (side; phones keep its notes in the form box instead).
 */
export function StorageSection({
  client,
  stats,
  storage,
  fmt,
}: {
  client: AdminStorageSectionClient;
  stats: AdminStats | null;
  storage: AdminStorageResponse | null;
  fmt: AdminFormat;
}) {
  const t = useTranslations("AdminView");
  return (
    <>
      {stats ? <Usage stats={stats} fmt={fmt} /> : <Unavailable title={t("storageTitle")} />}
      {storage && (
        <SettingsColumns
          main={<StorageForm client={client} initial={storage} />}
          side={
            <BentoBox
              title={t("storageAboutTitle")}
              tone="side"
              wrapTitle
              className="max-tab:hidden"
            >
              <p className="text-body-sm text-muted-foreground">{t("storageAboutBody1")}</p>
              <p className="text-body-sm text-muted-foreground">{t("storageAboutBody2")}</p>
              <p className="text-body-sm text-muted-foreground">{t("storageAboutBody3")}</p>
            </BentoBox>
          }
        />
      )}
    </>
  );
}

/** A section whose data could not be loaded: its own sentence, the rest of the page still works. */
export function Unavailable({ title }: { title: string }) {
  const t = useTranslations("AdminView");
  return (
    <BentoBox title={title} wrapTitle>
      <p className="text-body-sm text-muted-foreground">{t("unavailable")}</p>
    </BentoBox>
  );
}
