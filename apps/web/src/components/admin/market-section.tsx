"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  KeyRound,
  Lock,
  Minus,
  Pause,
  Pencil,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { AdminProvider, AdminProvidersResponse, ApiClient } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { SortableAdminRow } from "@/components/sortable-utils";
import { CredentialEditorPanel } from "@/components/admin/credential-editor-panel";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { useAutoSave } from "@/lib/use-auto-save";
import { cn } from "@/lib/utils";
import type { AdminFormat } from "./format";
import { SourceTag, StatusChip } from "./bits";

/** The slice of the API client this section needs (injectable for tests). */
export type AdminMarketClient = Pick<
  ApiClient,
  "updateAdminProviders" | "setAdminProviderCredential" | "clearAdminProviderCredential"
>;

/** Keyless providers (Yahoo, the scrapers): no key anywhere, yet they work. */
export function isKeyless(p: Pick<AdminProvider, "keySource" | "configured" | "hasKey">) {
  return p.keySource === null && p.configured && !p.hasKey;
}

export type ProviderState = "active" | "paused" | "noKey" | "off";

export function providerState(p: AdminProvider, now: Date): ProviderState {
  if (!p.configured) return "noKey";
  if (!p.enabled) return "off";
  if (p.pausedUntil && new Date(p.pausedUntil) > now) return "paused";
  return "active";
}

export interface MarketCounts {
  total: number;
  active: number;
  paused: number;
  noKey: number;
  off: number;
  db: number;
  env: number;
  missing: number;
  notNeeded: number;
}

export function marketCounts(providers: AdminProvider[], now: Date): MarketCounts {
  const states = providers.map((p) => providerState(p, now));
  const n = (s: ProviderState) => states.filter((x) => x === s).length;
  return {
    total: providers.length,
    active: n("active"),
    paused: n("paused"),
    noKey: n("noKey"),
    off: n("off"),
    db: providers.filter((p) => p.hasKey).length,
    env: providers.filter((p) => !p.hasKey && p.keySource === "env").length,
    missing: providers.filter((p) => !p.configured).length,
    notNeeded: providers.filter(isKeyless).length,
  };
}

// Order and switches (what one save sends) plus the key state, so a key saved or cleared in a
// row reaches the list even though it changes neither order nor switches.
const signature = (rows: AdminProvider[]) =>
  rows
    .map(
      (r) =>
        `${r.id}:${r.enabled ? 1 : 0}:${r.configured ? 1 : 0}:${r.hasKey ? 1 : 0}:${r.keyHint ?? ""}:${r.keySource ?? ""}:${r.pausedUntil ?? ""}`,
    )
    .join(",");

function KeyLine({ p, encryptionEnabled }: { p: AdminProvider; encryptionEnabled: boolean }) {
  const t = useTranslations("AdminView");
  if (isKeyless(p)) return <>{t("marketKeyNotNeeded")}</>;
  if (p.hasKey && p.keyHint)
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="tabular">{t("marketKeyHint", { hint: p.keyHint })}</span>
        <SourceTag source="db" />
      </span>
    );
  if (p.keySource === "env")
    return (
      <span className="inline-flex items-center gap-1.5">
        {t("marketKeyEnv")}
        <SourceTag source="env" />
      </span>
    );
  return <>{encryptionEnabled ? t("marketKeyNone") : t("marketKeyOff")}</>;
}

function Usage({ p, fmt }: { p: AdminProvider; fmt: AdminFormat }) {
  const ta = useTranslations("Admin");
  const u = p.usage;
  // Phones drop the empty line; from 760px the column keeps its dash.
  if (!u || u.used === null) return <span className="text-muted-foreground max-tab:hidden">—</span>;
  const window = { minute: ta("usageMinute"), day: ta("usageDay"), month: ta("usageMonth") }[
    u.window
  ];
  const text =
    u.limit !== null
      ? ta("usageUsedOfLimit", { used: fmt.count(u.used), limit: fmt.count(u.limit), window })
      : ta("usageUsed", { used: fmt.count(u.used), window });
  const share = u.limit ? Math.min(1, u.used / u.limit) : null;
  return (
    <span className="grid min-w-0 gap-1">
      {share !== null && (
        <span
          aria-hidden
          className="block h-1.5 w-full max-w-[17rem] overflow-hidden rounded-pill bg-muted"
        >
          <span
            className="block h-full rounded-pill bg-foreground/70"
            style={{ width: `${share * 100}%` }}
          />
        </span>
      )}
      <span className="tabular text-body-sm text-muted-foreground">
        {text}
        {u.source === "local" && ` (${ta("usageLocalHint")})`}
      </span>
    </span>
  );
}

function State({ p, now, fmt }: { p: AdminProvider; now: Date; fmt: AdminFormat }) {
  const t = useTranslations("AdminView");
  switch (providerState(p, now)) {
    case "active":
      return (
        <span className="inline-flex items-center gap-1.5 text-body-sm text-muted-foreground">
          <Check className="size-3.5" aria-hidden />
          {t("marketActive")}
        </span>
      );
    case "paused":
      return (
        <StatusChip icon={<Pause aria-hidden />}>
          {t("marketPaused", { time: `${fmt.when(new Date(p.pausedUntil!))} UTC` })}
        </StatusChip>
      );
    case "noKey":
      return <StatusChip icon={<KeyRound aria-hidden />}>{t("marketNoKey")}</StatusChip>;
    case "off":
      return <StatusChip icon={<Minus aria-hidden />}>{t("marketOff")}</StatusChip>;
  }
}

/**
 * Market data: the fallback order is the section. One row per provider (rank, name, key, quota,
 * state, switch, key button); the side box explains the order and counts the credentials.
 *
 * The save rule: the order and the switches save at once (one request for the whole list), with
 * the save toast and Undo (which puts back the previous order and switches). From 760px rows are
 * dragged by their grip (the keyboard works too); phones use Reorder mode with Move up / Move
 * down, every move saved. The key editor opens inside its row and is a form (Save / Cancel /
 * Clear key, which asks first).
 */
export function MarketSection({
  client,
  initial,
  now,
  fmt,
  initialReorder = false,
}: {
  client: AdminMarketClient;
  initial: AdminProvidersResponse;
  now: Date;
  fmt: AdminFormat;
  initialReorder?: boolean;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const [server, setServer] = React.useState(initial);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [reorder, setReorder] = React.useState(initialReorder);
  const { encryptionEnabled } = server;

  const list = useAutoSave<AdminProvider[]>({
    value: server.providers,
    isEqual: (a, b) => signature(a) === signature(b),
    save: async (rows) => {
      const res = await client.updateAdminProviders(
        rows.map((r, i) => ({ id: r.id, enabled: r.enabled, priority: i + 1 })),
      );
      setServer(res);
    },
  });
  const rows = list.value;

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length) return;
    void list.commit(arrayMove(list.current(), from, to));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const current = list.current();
    move(
      current.findIndex((r) => r.id === active.id),
      current.findIndex((r) => r.id === over.id),
    );
  };
  const toggle = (id: string, on: boolean) =>
    void list.commit(list.current().map((r) => (r.id === id ? { ...r, enabled: on } : r)));

  const counts = marketCounts(rows, now);
  const canEditKey = (p: AdminProvider) => encryptionEnabled && !isKeyless(p);

  const main = (
    <BentoBox title={t("marketTitle")} wrapTitle>
      <p className="-mt-2 text-body text-muted-foreground">
        <span className="font-medium text-foreground">{t("marketLead")}</span>
        {" · "}
        {t("marketSummary", {
          total: counts.total,
          active: counts.active,
          paused: counts.paused,
          noKey: counts.noKey,
          off: counts.off,
        })}
      </p>
      <div className="tab:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={reorder}
          onClick={() => setReorder((v) => !v)}
        >
          {reorder ? ta("done") : ta("reorder")}
        </Button>
      </div>
      <DndContext
        id="admin-market"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label={t("marketLead")} className="grid">
            {rows.map((p, i) => (
              <SortableAdminRow key={p.id} id={p.id} as="li" className="border-t border-line">
                {({ handleProps }) => (
                  <>
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 tab:grid-cols-[auto_2rem_minmax(0,1.3fr)_minmax(0,1.6fr)_minmax(0,1.3fr)_auto_3rem] tab:gap-x-4">
                      <button
                        type="button"
                        {...handleProps.attrs}
                        {...handleProps.listeners}
                        aria-label={t("marketDragFor", { provider: p.label })}
                        className="hidden size-hit cursor-grab items-center justify-center rounded-pill text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing tab:flex"
                      >
                        <GripVertical className="size-4" aria-hidden />
                      </button>
                      <span className="tabular w-6 text-center text-heading font-light text-muted-foreground">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-body font-semibold">{p.label}</div>
                        <div className="text-body-sm text-muted-foreground">
                          <KeyLine p={p} encryptionEnabled={encryptionEnabled} />
                        </div>
                      </div>
                      <div className="col-span-2 col-start-2 row-start-2 min-w-0 tab:col-span-1 tab:col-start-auto tab:row-start-auto">
                        <Usage p={p} fmt={fmt} />
                      </div>
                      <div className="col-span-2 col-start-2 row-start-3 min-w-0 tab:col-span-1 tab:col-start-auto tab:row-start-auto">
                        <State p={p} now={now} fmt={fmt} />
                      </div>
                      {/* Phones in Reorder mode: Move up / Move down replace the switch. */}
                      <div className="col-start-3 row-start-1 flex items-center justify-end gap-1 tab:col-start-auto tab:row-start-auto">
                        {reorder ? (
                          <span className="flex gap-1 tab:hidden">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={i === 0}
                              aria-label={t("marketMoveUpFor", { provider: p.label })}
                              onClick={() => move(i, i - 1)}
                            >
                              <ArrowUp aria-hidden />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={i === rows.length - 1}
                              aria-label={t("marketMoveDownFor", { provider: p.label })}
                              onClick={() => move(i, i + 1)}
                            >
                              <ArrowDown aria-hidden />
                            </Button>
                          </span>
                        ) : null}
                        <span
                          className={cn("flex min-h-hit items-center", reorder && "max-tab:hidden")}
                        >
                          {p.configured ? (
                            <Switch
                              checked={p.enabled}
                              onCheckedChange={(on) => toggle(p.id, on)}
                              aria-label={t("marketEnabledFor", { provider: p.label })}
                            />
                          ) : canEditKey(p) ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setEditing(p.id)}
                              aria-expanded={editing === p.id}
                              aria-controls={`market-credential-${p.id}`}
                            >
                              {ta("credentialSet")}
                            </Button>
                          ) : null}
                        </span>
                      </div>
                      <div
                        className={cn(
                          "col-start-3 row-start-2 flex justify-end tab:col-start-auto tab:row-start-auto",
                          reorder && "max-tab:hidden",
                        )}
                      >
                        {p.configured && canEditKey(p) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-expanded={editing === p.id}
                            aria-controls={`market-credential-${p.id}`}
                            aria-label={t("marketEditKeyFor", { provider: p.label })}
                            onClick={() => setEditing(editing === p.id ? null : p.id)}
                          >
                            <Pencil aria-hidden />
                          </Button>
                        )}
                      </div>
                    </div>
                    <Collapsible open={editing === p.id} id={`market-credential-${p.id}`}>
                      <CredentialEditorPanel
                        label={p.label}
                        hasCredential={p.hasKey}
                        hint={p.keyHint}
                        onSave={async (apiKey) =>
                          setServer(await client.setAdminProviderCredential(p.id, { apiKey }))
                        }
                        onClear={async () =>
                          setServer(await client.clearAdminProviderCredential(p.id))
                        }
                        onClose={() => setEditing(null)}
                      />
                    </Collapsible>
                  </>
                )}
              </SortableAdminRow>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </BentoBox>
  );

  const side = (
    <>
      <BentoBox title={t("marketHowTitle")} tone="side" wrapTitle>
        <p className="text-body-sm text-muted-foreground">{t("marketHowBody1")}</p>
        <p className="text-body-sm text-muted-foreground">{t("marketHowBody2")}</p>
      </BentoBox>
      <BentoBox title={t("credentialsTitle")} tone="side" wrapTitle>
        <EncryptionLine enabled={encryptionEnabled} />
        <dl className="grid text-body-sm">
          {(
            [
              ["credentialsDb", counts.db],
              ["credentialsEnv", counts.env],
              ["credentialsMissing", counts.missing],
              ["credentialsNotNeeded", counts.notNeeded],
            ] as const
          ).map(([key, n]) => (
            <div
              key={key}
              className="flex items-center justify-between border-t border-line py-1.5"
            >
              <dt className="text-muted-foreground">{t(key)}</dt>
              <dd className="tabular font-semibold">{n}</dd>
            </div>
          ))}
        </dl>
      </BentoBox>
    </>
  );

  return <SettingsColumns main={main} side={side} />;
}

/** "Credentials encrypted at rest · AES-256", or the key-management-off warning. */
export function EncryptionLine({ enabled }: { enabled: boolean }) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  if (enabled) {
    return (
      <p className="flex items-center gap-2 text-body-sm">
        <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-medium">{ta("credentialEncrypted")}</span>
        <span className="text-muted-foreground">· {ta("credentialEncryptedMeta")}</span>
      </p>
    );
  }
  return (
    <div className="grid gap-1 text-body-sm">
      <p className="flex items-center gap-2 font-semibold">
        <KeyRound className="size-3.5 shrink-0" aria-hidden />
        {t("encryptionOffTitle")}
      </p>
      <p className="text-muted-foreground">
        {ta("encryptionDisabled")}. {t("encryptionOffBody")}
      </p>
    </div>
  );
}
