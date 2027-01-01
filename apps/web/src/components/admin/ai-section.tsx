"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  Check,
  Cloud,
  Home,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { apiErrorCode } from "@portfolio/api-client";
import type {
  AdminAiConnection,
  AdminAiModel,
  AdminAiResponse,
  AdminAiTask,
  ApiClient,
  ImportStrategy,
  ProviderCredentialInput,
} from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { CredentialEditorPanel } from "@/components/admin/credential-editor-panel";
import { ModelCombobox } from "@/components/admin-ai/model-combobox";
import { EFFORTS, TASK_SAVE_ERRORS, type TaskFallback } from "@/components/admin-ai/types";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { useAutoSave } from "@/lib/use-auto-save";
import { cn } from "@/lib/utils";
import { SourceTag, StatusChip } from "./bits";
import { EncryptionLine } from "./market-section";

/** The slice of the API client this section needs (injectable for tests). */
export type AdminAiSectionClient = Pick<
  ApiClient,
  | "updateAdminAiTask"
  | "updateAdminAiProvider"
  | "setAdminAiCredential"
  | "clearAdminAiCredential"
  | "listAdminAiModels"
  | "updateAdminImportSettings"
>;

type Task = AdminAiTask["task"];
type Effort = (typeof EFFORTS)[number];

export const EFFORT_LABEL = {
  low: "aiEffortLevel.low",
  medium: "aiEffortLevel.medium",
  high: "aiEffortLevel.high",
  xhigh: "aiEffortLevel.xhigh",
  max: "aiEffortLevel.max",
} as const satisfies Record<Effort, string>;

/** The ids of the connection list and the "Connect a provider" jump target. */
export const AI_CONNECTIONS_ID = "ai-connections";

export const hasCredential = (c: AdminAiConnection) =>
  c.credential === "url" ? c.hasUrl || (c.optionalKey && c.hasKey) : c.hasKey;

/** The provider's model list for a task; reloads when the provider or its credential changes. */
function useModels(client: AdminAiSectionClient, provider: string, task: Task, credential: string) {
  const key = provider ? `${provider}|${task}|${credential}` : "";
  const [loaded, setLoaded] = React.useState<{
    key: string;
    models: AdminAiModel[];
    failed: boolean;
  }>();
  React.useEffect(() => {
    if (!provider) return;
    let stale = false;
    client
      .listAdminAiModels(provider, task)
      .then((r) => !stale && setLoaded({ key, models: r.models, failed: Boolean(r.error) }))
      .catch(() => !stale && setLoaded({ key, models: [], failed: true }));
    return () => {
      stale = true;
    };
  }, [client, provider, task, key]);
  const ready = loaded?.key === key;
  return {
    models: ready ? loaded.models : [],
    loading: Boolean(provider) && !ready,
    failed: ready && loaded.failed,
  };
}

interface TaskValue {
  provider: string | null;
  model: string | null;
  effort: string | null;
  fallback: TaskFallback | null;
}
const sameFallback = (a: TaskValue["fallback"], b: TaskValue["fallback"]) =>
  a?.provider === b?.provider && a?.model === b?.model;
const sameTask = (a: TaskValue, b: TaskValue) =>
  a.provider === b.provider &&
  a.model === b.model &&
  a.effort === b.effort &&
  sameFallback(a.fallback, b.fallback);

type TaskSaveError = (typeof TASK_SAVE_ERRORS)[keyof typeof TASK_SAVE_ERRORS];

function modelCredential(connection: AdminAiConnection | undefined) {
  return connection
    ? `${connection.hasKey}${connection.hasUrl}${connection.keySource}${connection.url ?? ""}${connection.keyHint ?? ""}`
    : "";
}

/**
 * One task row (document reading, the assistant): provider, model and (Claude, assistant)
 * reasoning effort, saved at once with the toast and Undo. A provider change does not save on its
 * own: the model list opens for the new provider and picking a model saves both. "Off" saves at
 * once.
 */
function TaskRow({
  setting,
  connections,
  client,
  onSaved,
  children,
}: {
  setting: AdminAiTask;
  connections: AdminAiConnection[];
  client: AdminAiSectionClient;
  onSaved: (res: AdminAiResponse) => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const { task } = setting;
  const providerId = React.useId();
  const effortId = React.useId();
  const errorId = React.useId();
  const [saveError, setSaveError] = React.useState<TaskSaveError | null>(null);
  const fallback = setting.fallback ?? null;
  const value = React.useMemo<TaskValue>(
    () => ({ provider: setting.provider, model: setting.model, effort: setting.effort, fallback }),
    [setting.provider, setting.model, setting.effort, fallback],
  );
  // Compare against the last server response when the queued request runs.
  const savedFallback = React.useRef<AdminAiTask["fallback"]>(fallback);
  // A fallback this row auto-cleared as ineligible. Undo of that save carries the old primary and
  // the old fallback; resending the fallback would be rejected, so keep clearing it until the
  // server holds a fallback again or the admin picks one explicitly.
  const clearedFallback = React.useRef<TaskValue["fallback"]>(null);
  React.useLayoutEffect(() => {
    savedFallback.current = fallback;
    if (fallback) clearedFallback.current = null;
  }, [fallback]);
  const auto = useAutoSave<TaskValue>({
    value,
    isEqual: sameTask,
    save: async (next) => {
      setSaveError(null);
      try {
        const nextConnection = connections.find((c) => c.id === next.provider);
        const nextRequiresLocalFallback =
          nextConnection?.local === true ||
          Boolean(nextConnection?.url && !/^https?:\/\//i.test(nextConnection.url));
        const fallbackConnection = next.fallback
          ? connections.find((c) => c.id === next.fallback!.provider)
          : undefined;
        const unchangedFallback = sameFallback(next.fallback, savedFallback.current);
        // The API re-validates the stored fallback against the next primary on every PATCH.
        // An unchanged fallback that is already unusable, or leaves a local primary's network
        // (or equals the primary), would reject a model/effort edit, so clear it in this PATCH.
        const staleFallback =
          next.fallback !== null &&
          (unchangedFallback
            ? !savedFallback.current?.usable ||
              (nextRequiresLocalFallback && fallbackConnection?.local !== true) ||
              (next.fallback.provider === next.provider && next.fallback.model === next.model)
            : sameFallback(next.fallback, clearedFallback.current));
        const fallbackPatch =
          unchangedFallback && !staleFallback
            ? {}
            : {
                fallback:
                  next.fallback && !staleFallback
                    ? { provider: next.fallback.provider, model: next.fallback.model }
                    : null,
              };
        const response = await client.updateAdminAiTask(task, {
          provider: next.provider,
          model: next.provider ? next.model : null,
          effort:
            next.provider === "claude" && task === "chat" ? (next.effort as Effort | null) : null,
          ...fallbackPatch,
        });
        savedFallback.current = response.tasks.find((row) => row.task === task)?.fallback ?? null;
        if (staleFallback && next.fallback) {
          clearedFallback.current = {
            provider: next.fallback.provider,
            model: next.fallback.model,
          };
        }
        onSaved(response);
      } catch (error) {
        const code = apiErrorCode(error);
        if (code && Object.hasOwn(TASK_SAVE_ERRORS, code)) {
          setSaveError(TASK_SAVE_ERRORS[code as keyof typeof TASK_SAVE_ERRORS]);
        }
        throw error;
      }
    },
  });
  // A provider picked but not saved yet: it needs a model first.
  const [pendingProvider, setPendingProvider] = React.useState<string | null>(null);
  const provider = pendingProvider ?? auto.value.provider ?? "";
  const model = pendingProvider ? "" : (auto.value.model ?? "");
  const connection = connections.find((c) => c.id === provider);
  const { models, loading, failed } = useModels(
    client,
    provider,
    task,
    modelCredential(connection),
  );
  const options = connections.filter((c) => c.configured || c.id === setting.provider);
  const showEffort = task === "chat" && provider === "claude";
  const local = connection?.local === true;
  // Match the API's fail-closed restriction for a URL whose locality cannot be judged.
  const requiresLocalFallback =
    local || Boolean(connection?.url && !/^https?:\/\//i.test(connection.url));
  const privacy =
    task === "chat"
      ? local
        ? ta("aiPrivacyLocalChat")
        : ta("aiPrivacyCloudChat", { provider: connection?.label ?? "" })
      : local
        ? ta("aiPrivacyLocalVision")
        : ta("aiPrivacyCloudVision", { provider: connection?.label ?? "" });
  const title = task === "vision" ? ta("aiVisionTitle") : ta("aiChatTitle");

  const pickProvider = (next: string) => {
    if (next === "") {
      setPendingProvider(null);
      void auto.commit({ provider: null, model: null, effort: null, fallback: null });
    } else if (next === auto.value.provider) {
      setPendingProvider(null);
    } else {
      setPendingProvider(next);
    }
  };
  const pickModel = (m: string) => {
    if (pendingProvider) {
      const p = pendingProvider;
      setPendingProvider(null);
      const current = auto.current();
      // A new primary can make the old fallback ineligible. Save the change atomically so Undo
      // can restore both providers.
      const fallbackConnection = connections.find((c) => c.id === current.fallback?.provider);
      const keepFallback =
        current.fallback?.provider !== p &&
        (!requiresLocalFallback || fallbackConnection?.local === true);
      void auto.commit({
        provider: p,
        model: m,
        effort: null,
        fallback: keepFallback ? current.fallback : null,
      });
    } else {
      void auto.commit({ ...auto.current(), model: m });
    }
  };

  return (
    <div
      data-testid={`ai-task-${task}`}
      className="grid gap-3 border-t border-line py-4 first:border-t-0 first:pt-0 desk:grid-cols-[12rem_minmax(0,1fr)] desk:gap-x-6"
    >
      <div>
        <h3 className="text-body font-semibold">{title}</h3>
        <p className="mt-0.5 text-body-sm text-muted-foreground">
          {task === "vision" ? t("aiVisionHint") : t("aiChatHint")}
        </p>
      </div>
      <div className="grid min-w-0 gap-3">
        <div className={cn("grid gap-3", showEffort ? "tab:grid-cols-3" : "tab:grid-cols-2")}>
          <div className="grid content-start gap-1.5">
            <label htmlFor={providerId} className="text-body-sm text-muted-foreground">
              {ta("aiProvider")}
            </label>
            <Select id={providerId} value={provider} onChange={(e) => pickProvider(e.target.value)}>
              <option value="">{ta("aiProviderOff")}</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.configured ? c.label : ta("aiProviderNotConnected", { label: c.label })}
                </option>
              ))}
            </Select>
          </div>
          {provider && (
            <div className="grid content-start gap-1.5">
              <span className="text-body-sm text-muted-foreground">{ta("aiModel")}</span>
              <ModelCombobox
                key={pendingProvider ?? "saved"}
                label={`${ta("aiModel")}: ${title}`}
                value={model}
                onChange={pickModel}
                models={models}
                loading={loading}
                failed={failed}
                capability={task === "vision" ? "vision" : "tools"}
                defaultOpen={Boolean(pendingProvider)}
              />
              {pendingProvider && (
                <span className="text-body-sm text-muted-foreground">{t("aiPickModel")}</span>
              )}
            </div>
          )}
          {showEffort && !pendingProvider && (
            <div className="grid content-start gap-1.5">
              <label htmlFor={effortId} className="text-body-sm text-muted-foreground">
                {ta("aiEffort")}
              </label>
              <Select
                id={effortId}
                value={auto.value.effort ?? ""}
                onChange={(e) =>
                  void auto.commit({ ...auto.current(), effort: e.target.value || null })
                }
              >
                <option value="">{ta("aiEffortDefault")}</option>
                {EFFORTS.map((e) => (
                  <option key={e} value={e}>
                    {ta(EFFORT_LABEL[e])}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        {provider ? (
          <p
            className={cn(
              "flex items-start gap-2 rounded-tile bg-muted px-3 py-2 text-body-sm",
              local ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {local ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            ) : (
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            )}
            {privacy}
          </p>
        ) : options.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3 rounded-tile bg-muted px-3 py-2">
            <p className="min-w-[12rem] flex-1 text-body-sm text-muted-foreground">
              {t("aiOffNoConnection")}
            </p>
            <Button asChild variant="outline" size="sm">
              <a href={`#${AI_CONNECTIONS_ID}`}>{t("aiConnectProvider")}</a>
            </Button>
          </div>
        ) : (
          <p role="status" className="text-body-sm text-muted-foreground">
            {ta("aiTaskOff")} {t("aiOffNote")}
          </p>
        )}
        {task === "vision" && (provider === "ollama" || provider === "openai-compatible") && (
          <p className="text-body-sm text-muted-foreground">{ta("aiOllamaPdf")}</p>
        )}
        {setting.provider && !setting.usable && !pendingProvider && (
          <p role="status" className="inline-flex items-center gap-1.5 text-body-sm font-medium">
            <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
            {ta("aiTaskUnusable")}
          </p>
        )}
        {provider && auto.value.provider && !pendingProvider && (
          <FallbackControls
            task={task}
            title={title}
            primary={provider}
            primaryLocal={requiresLocalFallback}
            saved={setting.fallback}
            value={auto.value.fallback}
            connections={connections}
            client={client}
            errorId={saveError ? errorId : undefined}
            onChange={(fallback) => {
              // An explicit pick is never the auto-cleared fallback; let the API validate it.
              clearedFallback.current = null;
              void auto.commit({ ...auto.current(), fallback });
            }}
          />
        )}
        {saveError && (
          <p id={errorId} role="alert" className="text-body-sm text-destructive">
            {ta(saveError)}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function FallbackControls({
  task,
  title,
  primary,
  primaryLocal,
  saved,
  value,
  connections,
  client,
  errorId,
  onChange,
}: {
  task: Task;
  title: string;
  primary: string;
  primaryLocal: boolean;
  saved: AdminAiTask["fallback"];
  value: TaskFallback | null;
  connections: AdminAiConnection[];
  client: AdminAiSectionClient;
  errorId?: string;
  onChange: (value: TaskFallback | null) => void;
}) {
  const t = useTranslations("Admin");
  const tv = useTranslations("AdminView");
  const id = React.useId();
  const hintId = React.useId();
  const [pending, setPending] = React.useState("");
  const options = connections.filter(
    (c) => c.configured && c.id !== primary && (!primaryLocal || c.local === true),
  );
  const pendingProvider = options.some((c) => c.id === pending) ? pending : "";
  const provider = pendingProvider || (value?.provider ?? "");
  const connection = connections.find((c) => c.id === provider);
  const { models, loading, failed } = useModels(
    client,
    provider,
    task,
    modelCredential(connection),
  );
  const local = connection?.local ?? (sameFallback(value, saved) && saved?.local === true);
  const label = connection?.label ?? provider;
  const unavailable = !pendingProvider && value && sameFallback(value, saved) && !saved?.usable;
  const currentIsOption = options.some((c) => c.id === provider);
  const privacy = local
    ? t(task === "chat" ? "aiPrivacyLocalChat" : "aiPrivacyLocalVision")
    : t(task === "chat" ? "aiFallbackPrivacyChat" : "aiFallbackPrivacyVision", { provider: label });

  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid gap-3 tab:grid-cols-2">
        <div className="grid min-w-0 content-start gap-1.5">
          <label htmlFor={id} className="text-body-sm text-muted-foreground">
            {t("aiFallback")}
          </label>
          <Select
            id={id}
            className="min-w-0"
            value={provider}
            aria-describedby={
              [primaryLocal && hintId, errorId].filter(Boolean).join(" ") || undefined
            }
            onChange={(e) => {
              const next = e.target.value;
              setPending(next === value?.provider ? "" : next);
              if (!next) onChange(null);
            }}
          >
            <option value="">{t("aiFallbackNone")}</option>
            {provider && !currentIsOption && (
              <option value={provider} disabled>
                {connection?.configured ? label : t("aiProviderNotConnected", { label })}
              </option>
            )}
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
          {primaryLocal && (
            <p id={hintId} className="text-body-sm text-muted-foreground">
              {t("aiFallbackLocalHint")}
            </p>
          )}
        </div>
        {provider && (
          <div className="grid min-w-0 content-start gap-1.5">
            <span className="text-body-sm text-muted-foreground">{t("aiFallbackModel")}</span>
            <ModelCombobox
              key={provider}
              label={`${t("aiFallbackModel")}: ${title}`}
              value={pendingProvider ? "" : (value?.model ?? "")}
              onChange={(model) => {
                setPending("");
                onChange({ provider, model });
              }}
              models={models}
              loading={loading}
              failed={failed}
              disabled={!currentIsOption}
              capability={task === "vision" ? "vision" : "tools"}
              defaultOpen={Boolean(pendingProvider)}
            />
            {pendingProvider && (
              <span className="text-body-sm text-muted-foreground">{tv("aiPickModel")}</span>
            )}
          </div>
        )}
      </div>
      {provider && !unavailable && (
        <p
          className={cn(
            "flex items-start gap-2 rounded-tile bg-muted px-3 py-2 text-body-sm",
            local ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {local ? (
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          {privacy}
        </p>
      )}
      {unavailable && (
        <p role="status" className="inline-flex items-center gap-1.5 text-body-sm font-medium">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          {t("aiFallbackUnusable")}
        </p>
      )}
    </div>
  );
}

const STRATEGIES: {
  value: ImportStrategy;
  title: "firstStepParser" | "firstStepVision";
  hint: "firstStepParserHint" | "firstStepVisionHint";
}[] = [
  { value: "parser_first", title: "firstStepParser", hint: "firstStepParserHint" },
  { value: "vision_only", title: "firstStepVision", hint: "firstStepVisionHint" },
];

/** "First step for screenshots and PDFs": the import strategy, a sub-row of Document reading. */
function FirstStep({ initial, client }: { initial: ImportStrategy; client: AdminAiSectionClient }) {
  const t = useTranslations("AdminView");
  const labelId = React.useId();
  const auto = useAutoSave<ImportStrategy>({
    value: initial,
    save: (next) => client.updateAdminImportSettings({ strategy: next }),
  });
  return (
    <div className="grid gap-3 border-t border-dashed border-line pt-4 desk:col-span-2 desk:grid-cols-[12rem_minmax(0,1fr)] desk:gap-x-6 desk:pl-4">
      <div>
        <h4 id={labelId} className="text-body font-semibold">
          {t("firstStepTitle")}
        </h4>
        <p className="mt-0.5 text-body-sm text-muted-foreground">{t("firstStepHint")}</p>
      </div>
      <div role="radiogroup" aria-labelledby={labelId} className="grid gap-3 tab:grid-cols-2">
        {STRATEGIES.map((s) => {
          const on = auto.value === s.value;
          return (
            <button
              key={s.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => void auto.commit(s.value)}
              className={cn(
                "flex min-h-hit items-start gap-3 rounded-tile p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                on
                  ? "shadow-[inset_0_0_0_2px_var(--foreground)]"
                  : "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-muted/50",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-pill",
                  on
                    ? "shadow-[inset_0_0_0_2px_var(--foreground)]"
                    : "shadow-[inset_0_0_0_1px_var(--line-strong)]",
                )}
              >
                {on && <span className="size-2.5 rounded-pill bg-foreground" />}
              </span>
              <span className="min-w-0">
                <span className="block text-body font-semibold">{t(s.title)}</span>
                <span className="mt-0.5 block text-body-sm text-muted-foreground">{t(s.hint)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type TestResult = { state: "testing" } | { state: "ok" } | { state: "failed"; code: string };

function ConnectionRow({
  c,
  encryptionEnabled,
  client,
  editing,
  onEdit,
  onChange,
}: {
  c: AdminAiConnection;
  encryptionEnabled: boolean;
  client: AdminAiSectionClient;
  editing: boolean;
  onEdit: (open: boolean) => void;
  onChange: (res: AdminAiResponse) => void;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const panelId = React.useId();
  const [test, setTest] = React.useState<TestResult | null>(null);
  const isUrl = c.credential === "url";
  const stored = hasCredential(c);

  const runTest = async () => {
    setTest({ state: "testing" });
    try {
      const res = await client.listAdminAiModels(c.id, "chat");
      setTest(res.error ? { state: "failed", code: res.error } : { state: "ok" });
    } catch {
      setTest({ state: "failed", code: "provider_unreachable" });
    }
  };

  const retain = useAutoSave<boolean>({
    value: c.allowDataCollection === true,
    save: async (on) =>
      onChange(await client.updateAdminAiProvider(c.id, { allowDataCollection: on })),
  });

  let credentialText: React.ReactNode;
  if (isUrl) {
    credentialText = c.url ? (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span className="truncate tabular">{c.url}</span>
        {c.keySource && <SourceTag source={c.hasUrl ? "db" : "env"} />}
      </span>
    ) : (
      t("connUrlNone")
    );
  } else if (c.hasKey && c.keyHint) {
    credentialText = (
      <span className="inline-flex items-center gap-1.5">
        <span className="tabular">{t("connKeyHint", { hint: c.keyHint })}</span>
        <SourceTag source="db" />
      </span>
    );
  } else if (c.keySource === "env") {
    credentialText = (
      <span className="inline-flex items-center gap-1.5">
        {t("connKeyEnv")}
        <SourceTag source="env" />
      </span>
    );
  } else {
    credentialText = t("connKeyNone");
  }

  const status = !c.configured ? (
    t("connNotSetUp")
  ) : test?.state === "ok" ? (
    <span className="inline-flex items-center gap-1.5">
      <Check className="size-3.5" aria-hidden />
      {t("connConnected")}
    </span>
  ) : test?.state === "failed" ? (
    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
      <XCircle className="size-3.5" aria-hidden />
      {ta("aiTestFailed", { code: test.code })}
    </span>
  ) : (
    t("connNotTested")
  );

  return (
    <li className="border-t border-line">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3 desk:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1.6fr)_minmax(0,1fr)_auto]">
        <span className="min-w-0 truncate text-body font-semibold">{c.label}</span>
        <div className="col-start-2 row-start-1 flex justify-end gap-2 desk:col-start-5">
          {c.configured && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runTest()}
              disabled={test?.state === "testing"}
              aria-label={t("connTestFor", { provider: c.label })}
            >
              {test?.state === "testing" ? <Spinner size="sm" /> : ta("aiTest")}
            </Button>
          )}
          {encryptionEnabled &&
            (c.configured ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-expanded={editing}
                aria-controls={panelId}
                aria-label={
                  isUrl
                    ? t("connEditUrlFor", { provider: c.label })
                    : t("connEditKeyFor", { provider: c.label })
                }
                onClick={() => onEdit(!editing)}
              >
                <Pencil aria-hidden />
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={editing}
                aria-controls={panelId}
                onClick={() => onEdit(true)}
              >
                {isUrl ? t("connSetUrl") : ta("credentialSet")}
              </Button>
            ))}
        </div>
        <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-muted-foreground desk:contents">
          <span className="desk:col-start-2 desk:row-start-1">
            {c.local === true && (
              <StatusChip icon={<Home aria-hidden />}>{ta("aiLocal")}</StatusChip>
            )}
            {c.local === false && (
              <StatusChip icon={<Cloud aria-hidden />}>{ta("aiRemote")}</StatusChip>
            )}
          </span>
          <span className="min-w-0 desk:col-start-3 desk:row-start-1">{credentialText}</span>
          <span role="status" className="desk:col-start-4 desk:row-start-1">
            {status}
          </span>
        </div>
      </div>
      {c.id === "openrouter" && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-tile bg-muted px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-body-sm font-semibold">{ta("aiDataCollection")}</div>
            <p className="mt-0.5 text-body-sm text-muted-foreground">
              {ta("aiDataCollectionHint")}
            </p>
          </div>
          <Switch
            checked={retain.value}
            onCheckedChange={(on) => void retain.commit(on)}
            aria-label={ta("aiDataCollection")}
          />
        </div>
      )}
      <Collapsible open={editing} id={panelId}>
        <CredentialEditorPanel
          label={c.label}
          isUrl={isUrl}
          // Prefill only a stored URL: saving an env one would silently pin it in the DB.
          initialValue={isUrl && c.hasUrl ? (c.url ?? "") : ""}
          urlPlaceholder={
            c.id === "openai-compatible" ? ta("aiOpenAiCompatUrlPlaceholder") : undefined
          }
          optionalKey={isUrl && c.optionalKey}
          hasKey={c.hasKey}
          hasCredential={stored}
          hint={c.keyHint}
          onSave={async (value, key) => {
            const body: ProviderCredentialInput = isUrl
              ? { urlOverride: value, ...(key ? { apiKey: key } : {}) }
              : { apiKey: value };
            onChange(await client.setAdminAiCredential(c.id, body));
            setTest(null); // the old result was for the old key or URL
          }}
          onClear={async () => {
            onChange(await client.clearAdminAiCredential(c.id));
            setTest(null);
          }}
          onClose={() => onEdit(false)}
        />
      </Collapsible>
    </li>
  );
}

/**
 * AI: "who does what" (one provider + model per task, the first step for screenshots and PDFs
 * under Document reading) and the provider connections, in one main box; the side box explains
 * how connections work.
 */
export function AiSection({
  client,
  initial,
  importStrategy,
}: {
  client: AdminAiSectionClient;
  initial: AdminAiResponse;
  /** null when the import settings could not be loaded (the first-step row is left out). */
  importStrategy: ImportStrategy | null;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const [view, setView] = React.useState(initial);
  const [editing, setEditing] = React.useState<string | null>(null);
  const connected = view.connections.filter((c) => c.configured).length;

  const main = (
    <BentoBox title={t("aiTitle")} wrapTitle>
      <p className="-mt-2 text-body text-muted-foreground">
        <span className="font-medium text-foreground">{t("aiLead")}</span>
        {" · "}
        {t("aiLeadHint")}
      </p>
      <div className="grid">
        {view.tasks.map((setting) => (
          <TaskRow
            key={setting.task}
            setting={setting}
            connections={view.connections}
            client={client}
            onSaved={setView}
          >
            {setting.task === "vision" && importStrategy && (
              <FirstStep initial={importStrategy} client={client} />
            )}
          </TaskRow>
        ))}
      </div>
      <div
        id={AI_CONNECTIONS_ID}
        tabIndex={-1}
        className="scroll-mt-[calc(var(--topbar-h)+var(--jump-h,0px)+16px)] focus:outline-none"
      >
        <h3 className="flex flex-wrap items-baseline gap-x-3 border-t border-line pt-4 text-body-sm">
          <span className="font-semibold uppercase tracking-label text-muted-foreground">
            {ta("aiConnections")}
          </span>
          <span className="text-muted-foreground">
            {t("connectionsSummary", {
              total: view.connections.length,
              connected,
              missing: view.connections.length - connected,
            })}
          </span>
        </h3>
        <ul className="mt-2 grid">
          {view.connections.map((c) => (
            <ConnectionRow
              key={c.id}
              c={c}
              encryptionEnabled={view.encryptionEnabled}
              client={client}
              editing={editing === c.id}
              onEdit={(open) => setEditing(open ? c.id : null)}
              onChange={setView}
            />
          ))}
        </ul>
      </div>
    </BentoBox>
  );

  const side = (
    <BentoBox title={t("aiHowTitle")} tone="side" wrapTitle>
      <p className="text-body-sm text-muted-foreground">{t("aiHowBody1")}</p>
      <p className="text-body-sm text-muted-foreground">{t("aiHowBody2")}</p>
      <EncryptionLine enabled={view.encryptionEnabled} />
    </BentoBox>
  );

  return <SettingsColumns main={main} side={side} />;
}
