import { aiProviderSettings, aiTaskSettings, providerCredentials } from "@portfolio/db";
import { getDb, getEncryption } from "../../db/client.js";
import type { AttachmentSupport, ChatProvider } from "../chat/types.js";
import type { ResolvedSecret } from "../market-data/types.js";
import type { Logger, ScreenshotParser } from "../parsers/types.js";
import { deriveTask, OFF, type TaskSetting } from "./derive.js";
import { FallbackScreenshotParser } from "./fallback-parser.js";
import { listModels } from "./models.js";
import {
  AI_TASKS,
  env,
  findProvider,
  isLocalProvider,
  type AiTask,
  type AiProviderDescriptor,
} from "./registry.js";

/** `provider_credentials` rows of the AI providers are stored as `ai:<provider id>`. */
export const AI_CREDENTIAL_PREFIX = "ai:";

export interface AiConfig {
  /** The admin's stored settings. */
  tasks: Map<AiTask, TaskSetting>;
  /**
   * A task with no stored row is off, never derived from env: only `seedAiTaskSettings` may turn
   * env into a selection. If the seed failed, or a task was stored as an explicit "off", env
   * must not quietly switch a provider on.
   * Under test there is no DB, so the env-derived choice stands in for the seed.
   */
  envFallback: boolean;
  credentials: Map<string, ResolvedSecret>;
  /** The stored credential rows as read (encrypted), so the admin view needs no second query. */
  credentialRows: StoredCredentialRow[];
  /** OpenRouter: the admin's data-collection switch (absent / null = default). */
  allowDataCollection: Map<string, boolean | null>;
}

export interface StoredCredentialRow {
  /** The provider id (the `ai:` prefix stripped). */
  provider: string;
  apiKeyEnc: string | null;
  urlOverride: string | null;
}

/** The stored (still encrypted) credential rows of the AI providers. */
export async function loadCredentialRows(): Promise<StoredCredentialRow[]> {
  const rows = await getDb().select().from(providerCredentials);
  return rows
    .filter((r) => r.provider.startsWith(AI_CREDENTIAL_PREFIX))
    .map((r) => ({
      provider: r.provider.slice(AI_CREDENTIAL_PREFIX.length),
      apiKeyEnc: r.apiKeyEnc,
      urlOverride: r.urlOverride,
    }));
}

/**
 * Decrypt stored credentials. A DB key/URL wins over the env fallback (applied by the
 * descriptors); a row that fails to decrypt is skipped so env can take over.
 */
export function decryptCredentials(rows: StoredCredentialRow[]): Map<string, ResolvedSecret> {
  const enc = getEncryption();
  const out = new Map<string, ResolvedSecret>();
  for (const row of rows) {
    const secret: ResolvedSecret = {};
    if (row.apiKeyEnc) {
      try {
        secret.apiKey = enc.decryptString(row.apiKeyEnc);
      } catch (err) {
        // Skip the key; the env var acts as fallback.
        console.error(
          `[ai] stored API key for ${row.provider} cannot be decrypted with the current encryption key:`,
          err,
        );
      }
    }
    if (row.urlOverride) secret.url = row.urlOverride;
    if (secret.apiKey !== undefined || secret.url !== undefined) out.set(row.provider, secret);
  }
  return out;
}

export async function resolveAiCredentials(): Promise<Map<string, ResolvedSecret>> {
  return decryptCredentials(await loadCredentialRows());
}

/**
 * The current AI configuration. Tests (and DB-less setups) use env-only selection, so there are
 * no queries then; a test that needs the DB layer sets NODE_ENV to something else.
 */
export async function loadAiConfig(): Promise<AiConfig> {
  if (process.env.NODE_ENV === "test") {
    return {
      tasks: new Map(),
      envFallback: true,
      credentials: new Map(),
      credentialRows: [],
      allowDataCollection: new Map(),
    };
  }
  const db = getDb();
  const [taskRows, providerRows, credentialRows] = await Promise.all([
    db.select().from(aiTaskSettings),
    db.select().from(aiProviderSettings),
    loadCredentialRows(),
  ]);
  const tasks = new Map<AiTask, TaskSetting>();
  for (const r of taskRows) {
    if ((AI_TASKS as readonly string[]).includes(r.task)) {
      const fallback =
        r.fallbackProvider && r.fallbackModel
          ? { provider: r.fallbackProvider, model: r.fallbackModel }
          : null;
      tasks.set(r.task as AiTask, {
        provider: r.provider,
        model: r.model,
        effort: r.effort,
        fallback,
      });
    }
  }
  return {
    tasks,
    envFallback: false,
    credentials: decryptCredentials(credentialRows),
    credentialRows,
    allowDataCollection: new Map(providerRows.map((r) => [r.provider, r.allowDataCollection])),
  };
}

export interface ResolvedFallback {
  provider: string;
  model: string;
  /** Would be called: runnable, and allowed by the local-or-nothing rule. */
  usable: boolean;
  local: boolean;
}

export interface ResolvedTask extends Omit<TaskSetting, "fallback"> {
  task: AiTask;
  /** Runnable now: a known provider with a credential and a model. */
  usable: boolean;
  fallback: ResolvedFallback | null;
}

/**
 * Local or nothing: a task whose primary is on the operator's own network must never fall back
 * to a provider that is not. Both are judged by the URL they have now, since it can be repointed
 * after the fallback was saved. An unknown fallback provider is not local. A primary URL that
 * is not http(s) (an env value without a scheme) can't be judged, so it is treated as local.
 */
export function fallbackLeavesNetwork(
  primary: string | null,
  fallback: string,
  cfg: AiConfig,
): boolean {
  const isLocal = (id: string | null) => {
    const d = findProvider(id);
    return Boolean(d && isLocalProvider(d, cfg.credentials.get(d.id)) === true);
  };
  const p = findProvider(primary);
  const url = p?.baseUrl(cfg.credentials.get(p.id));
  const unjudged = Boolean(url && !/^https?:\/\//i.test(url));
  return (unjudged || isLocal(primary)) && !isLocal(fallback);
}

function resolveFallback(
  task: AiTask,
  setting: TaskSetting,
  cfg: AiConfig,
  log?: Logger,
): ResolvedFallback | null {
  if (!setting.fallback) return null;
  const { provider, model } = setting.fallback;
  const d = findProvider(provider);
  const secret = d && cfg.credentials.get(d.id);
  const blocked = fallbackLeavesNetwork(setting.provider, provider, cfg);
  if (blocked) {
    log?.warn(
      { task, provider: setting.provider, fallback: provider },
      "ignoring a non-local fallback of a local AI provider",
    );
  }
  return {
    provider,
    model,
    usable: !blocked && Boolean(d && model && d.isConfigured(secret)),
    local: Boolean(d && isLocalProvider(d, secret) === true),
  };
}

export function resolveTask(task: AiTask, cfg: AiConfig, log?: Logger): ResolvedTask {
  const stored = cfg.tasks.get(task);
  const setting = stored ?? (cfg.envFallback ? deriveTask(task, cfg.credentials) : OFF);
  const d = findProvider(setting.provider);
  return {
    task,
    provider: setting.provider,
    model: setting.model,
    effort: setting.effort,
    usable: Boolean(d && setting.model && d.isConfigured(cfg.credentials.get(d.id))),
    fallback: resolveFallback(task, setting, cfg, log),
  };
}

/**
 * OpenRouter's data-collection switch. Once the admin has a stored option it decides (null =
 * the default, deny); the env var applies only before any is stored (and is seeded into it).
 */
export function allowsDataCollection(cfg: AiConfig, provider: string): boolean {
  return cfg.allowDataCollection.has(provider)
    ? cfg.allowDataCollection.get(provider) === true
    : env("OPENROUTER_ALLOW_DATA_COLLECTION") === "true";
}

/**
 * What the vision task resolves to when it can't run (off, unknown provider, no model): not a
 * stand-in for some other provider, so a misconfiguration is never logged as that provider's
 * problem. `isConfigured()` is false and the import route answers 503 before `parse` is called.
 */
class OffVisionParser implements ScreenshotParser {
  constructor(readonly name: string) {}
  isConfigured() {
    return false;
  }
  async parse(): Promise<never> {
    throw new Error("screenshot_parser_not_configured");
  }
}

/**
 * The parser for the vision task, built per call (a few tiny queries per upload) so an admin
 * change applies immediately, without a restart. A task that is off or has no model gets an
 * inert parser named after the selected provider, or "off". With a usable fallback, a runnable
 * primary is wrapped so a retryable failure goes to the fallback once.
 */
export async function resolveScreenshotParser(log?: Logger): Promise<ScreenshotParser> {
  const cfg = await loadAiConfig();
  const t = resolveTask("vision", cfg, log);
  const d = findProvider(t.provider);
  if (!d || !t.model) return new OffVisionParser(d?.id ?? "off");
  const primary = d.createVision(cfg.credentials.get(d.id), t.model);
  const fallback = t.fallback?.usable ? findProvider(t.fallback.provider) : undefined;
  if (!fallback || !primary.isConfigured()) return primary;
  return new FallbackScreenshotParser(
    primary,
    fallback.createVision(cfg.credentials.get(fallback.id), t.fallback!.model),
  );
}

function createChatProvider(
  cfg: AiConfig,
  d: AiProviderDescriptor,
  model: string,
  effort?: string,
): ChatProvider {
  const secret = cfg.credentials.get(d.id);
  const provider = d.createChat(secret, model, {
    effort,
    allowDataCollection: allowsDataCollection(cfg, d.id),
  });
  // Claude and Gemini answer for themselves. The OpenAI-compatible family has no native PDF input
  // and image support is per model, so ask the provider's own model list (cached) about this one.
  if (!provider.attachmentSupport) {
    provider.attachmentSupport = async (): Promise<AttachmentSupport> => {
      const { models, error } = await listModels(d.id, "chat", secret);
      const vision = error ? null : (models.find((m) => m.id === model)?.vision ?? null);
      return { images: vision === true ? "yes" : vision === false ? "no" : "maybe", pdf: false };
    };
  }
  return provider;
}

/**
 * The provider that answers chat, or null when chat is off or not usable. A usable fallback is
 * attached to it; the chat loop decides when to call it.
 */
export async function getChatProvider(log?: Logger): Promise<ChatProvider | null> {
  const cfg = await loadAiConfig();
  const t = resolveTask("chat", cfg, log);
  const d = findProvider(t.provider);
  if (!d || !t.model || !t.usable) return null;
  const provider = createChatProvider(cfg, d, t.model, t.effort ?? undefined);
  const f = t.fallback?.usable ? findProvider(t.fallback.provider) : undefined;
  if (f) provider.fallback = createChatProvider(cfg, f, t.fallback!.model);
  return provider;
}
