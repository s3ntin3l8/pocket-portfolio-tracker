import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { storageSettings } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, ensureDb, getDb } from "../../src/db/client.js";
import {
  clearStorageSecret,
  setStorageSecret,
  updateStorageSettings,
} from "../../src/services/storage-settings.js";
import { EncryptionService } from "../../src/services/encryption.js";
import {
  FolderProvider,
  getStorageProvider,
  invalidateStorage,
  S3Provider,
} from "../../src/storage/index.js";

// Startup with the real storage plugin. NODE_ENV stays "test", so nothing is sent to any
// object store (test/s3-guard.ts would fail the test if it were).
const KEYS = ["STORAGE_PROVIDER", "STORAGE_BUCKET", "STORAGE_ENDPOINT"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const FILE_DB_URL = process.env.DATABASE_URL;
const REFUSAL = /STORAGE_BUCKET.*STORAGE_PROVIDER=folder/;

type Env = Partial<Record<(typeof KEYS)[number], string>>;

function setEnv(env: Env) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
}

/** Start an app with `env` and hand it to `check`. */
async function start(
  env: Env,
  check: (app: Awaited<ReturnType<typeof buildApp>>) => Promise<void>,
) {
  setEnv(env);
  const app = await buildApp();
  try {
    await check(app);
  } finally {
    await app.close();
  }
}

beforeEach(async () => {
  // app.close() closes the database; buildApp would reopen it, the row helpers would not.
  await ensureDb(FILE_DB_URL);
  await getDb().delete(storageSettings);
  invalidateStorage();
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  invalidateStorage();
});

beforeAll(async () => {
  await ensureDb(FILE_DB_URL);
});

afterAll(async () => {
  await closeDb();
});

describe("startup without saved storage settings", () => {
  it.each<[string, Env]>([
    ["no storage settings at all", {}],
    ["an empty bucket", { STORAGE_PROVIDER: "s3", STORAGE_BUCKET: "" }],
    ["a blank bucket", { STORAGE_BUCKET: "  " }],
    ["an endpoint but no bucket", { STORAGE_ENDPOINT: "http://127.0.0.1:9" }],
  ])("refuses %s", async (_name, env) => {
    setEnv(env);
    await expect(buildApp()).rejects.toThrow(REFUSAL);
  });

  it.each<[string, Env]>([
    ["an endpoint and a bucket", { STORAGE_ENDPOINT: "http://127.0.0.1:9", STORAGE_BUCKET: "b" }],
    ["a bucket on AWS (no endpoint)", { STORAGE_BUCKET: "b" }],
  ])("starts with %s", async (_name, env) => {
    await start(env, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(S3Provider);
    });
  });

  it("starts with the folder provider and no bucket", async () => {
    await start({ STORAGE_PROVIDER: "folder" }, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(FolderProvider);
    });
  });
});

describe("startup with saved storage settings", () => {
  it("starts when the bucket is only in the saved row", async () => {
    await updateStorageSettings(getDb(), { activeProvider: "s3", s3Bucket: "saved" });
    await start({}, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(S3Provider);
    });
  });

  it("starts when the folder provider is only in the saved row", async () => {
    await updateStorageSettings(getDb(), { activeProvider: "folder" });
    await start({}, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(FolderProvider);
    });
  });

  it("starts when a saved S3 row takes its bucket from the env", async () => {
    await updateStorageSettings(getDb(), { activeProvider: "s3" });
    await start({ STORAGE_BUCKET: "b" }, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(S3Provider);
    });
  });

  it.each<[string, Env]>([
    ["no env settings", {}],
    ["an env folder provider, which the row overrides", { STORAGE_PROVIDER: "folder" }],
  ])("starts but refuses storage for a saved S3 row without a bucket: %s", async (_n, env) => {
    await updateStorageSettings(getDb(), { activeProvider: "s3" });
    await start(env, async (app) => {
      await expect(
        app.storage.put("k", Buffer.from("x"), { mimeType: "text/plain" }),
      ).rejects.toThrow(REFUSAL);
      await expect(app.storage.getSignedUrl("k")).rejects.toThrow(REFUSAL);
      const res = await app.inject({ method: "GET", url: "/storage/k" });
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatch(REFUSAL);
    });
  });

  it("uses the env bucket when the saved one is blank", async () => {
    await updateStorageSettings(getDb(), { activeProvider: "s3", s3Bucket: "  " });
    await start({ STORAGE_BUCKET: "b" }, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(S3Provider);
    });
  });

  it.each(["set", "clear"])("keeps the env folder provider when the secret is %s", async (op) => {
    const encryption = new EncryptionService({ key: Buffer.alloc(32, 1).toString("base64url") });
    if (op === "set") await setStorageSecret(getDb(), encryption, "example", "folder");
    else await clearStorageSecret(getDb(), "folder");
    await start({ STORAGE_PROVIDER: "folder" }, async (app) => {
      expect(await getStorageProvider(app)).toBeInstanceOf(FolderProvider);
    });
  });

  it("works again once the saved settings are fixed, without a restart", async () => {
    await updateStorageSettings(getDb(), { activeProvider: "s3" });
    await start({}, async (app) => {
      await expect(getStorageProvider(app)).rejects.toThrow(REFUSAL);
      await updateStorageSettings(getDb(), { activeProvider: "folder" });
      invalidateStorage();
      expect(await getStorageProvider(app)).toBeInstanceOf(FolderProvider);
    });
  });
});
