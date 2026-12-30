import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildApp } from "../../src/app.js";
import { closeDb, ensureDb } from "../../src/db/client.js";
import { loadConfig, loadDotenvEarly } from "../../src/plugins/env.js";

// test/setup.ts points DATABASE_URL at this file's copy of the pre-migrated template.
const FILE_DB_URL = process.env.DATABASE_URL;
// And storage at a temporary folder.
const FILE_STORAGE_PROVIDER = process.env.STORAGE_PROVIDER;
const FILE_STORAGE_PATH = process.env.STORAGE_FOLDER_PATH;
const FILE_STORAGE_BUCKET = process.env.STORAGE_BUCKET;

describe("env plugin", () => {
  // These tests clear DATABASE_URL to check the config default, which would have
  // buildApp replay every migration into a fresh in-memory PGlite. On a loaded host
  // that outlasts avvio's plugin timeout, and the abandoned migrate then races the
  // next test's ("type already exists"). Open this file's pre-migrated database
  // first: buildApp's ensureDb reuses the open instance, and its migrate is a no-op.
  beforeEach(async () => {
    await ensureDb(FILE_DB_URL);
  });

  afterEach(async () => {
    await closeDb();
    delete process.env.PORT;
    delete process.env.LOG_LEVEL;
    delete process.env.DATABASE_URL;
    delete process.env.DB_ENCRYPTION_KEY;
    delete process.env.CORS_ORIGIN;
    delete process.env.RATE_LIMIT_MAX;
    delete process.env.RATE_LIMIT_WINDOW;
    delete process.env.TRUSTED_PROXY_CIDRS;
    process.env.STORAGE_PROVIDER = FILE_STORAGE_PROVIDER;
    process.env.STORAGE_FOLDER_PATH = FILE_STORAGE_PATH;
    if (FILE_STORAGE_BUCKET === undefined) delete process.env.STORAGE_BUCKET;
    else process.env.STORAGE_BUCKET = FILE_STORAGE_BUCKET;
  });

  it("loads with default values (NODE_ENV may be set by test runner)", async () => {
    // Clear the per-file DATABASE_URL injected by test/setup.ts to assert the
    // schema default is applied.
    delete process.env.DATABASE_URL;
    // Likewise the folder storage test/setup.ts selects.
    delete process.env.STORAGE_PROVIDER;
    delete process.env.STORAGE_FOLDER_PATH;
    delete process.env.STORAGE_BUCKET;
    // loadConfig, not buildApp: with these defaults the app refuses to start (no bucket).
    const app = { config: await loadConfig() };
    expect(app.config.PORT).toBe(3000);
    expect(app.config.LOG_LEVEL).toBe("info");
    expect(app.config.DATABASE_URL).toBe("postgres://postgres:postgres@localhost:5432/portfolio");
    expect(app.config.DB_ENCRYPTION_KEY).toBe("");
    expect(app.config.CORS_ORIGIN).toBe("");
    expect(app.config.RATE_LIMIT_MAX).toBe(600);
    expect(app.config.RATE_LIMIT_WINDOW).toBe("1 minute");
    expect(app.config.TRUSTED_PROXY_CIDRS).toBe("");
    expect(app.config.MARKET_DATA_TTL_MS).toBe(900000);
    // Storage defaults
    expect(app.config.STORAGE_PROVIDER).toBe("s3");
    expect(app.config.STORAGE_ENDPOINT).toBe("");
    expect(app.config.STORAGE_REGION).toBe("us-east-1");
    expect(app.config.STORAGE_BUCKET).toBe("");
    expect(app.config.STORAGE_ACCESS_KEY).toBe("");
    expect(app.config.STORAGE_SECRET_KEY).toBe("");
    expect(app.config.STORAGE_FORCE_PATH_STYLE).toBe(true);
    expect(app.config.STORAGE_SIGNED_URL_TTL).toBe(3600);
  });

  it("respects environment variable overrides", async () => {
    process.env.PORT = "4000";
    process.env.LOG_LEVEL = "debug";

    const app = await buildApp();
    expect(app.config.PORT).toBe(4000);
    expect(app.config.LOG_LEVEL).toBe("debug");
    await app.close();
  });
});

describe("loadDotenvEarly", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "pocket-dotenv-"));
    writeFileSync(path.join(dir, ".env"), "TRUSTED_PROXY_CIDRS=127.0.0.1\nLOG_LEVEL=debug\n");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("loads the .env of the given directory", () => {
    const env: NodeJS.ProcessEnv = {};
    loadDotenvEarly(env, dir);
    expect(env).toEqual({ TRUSTED_PROXY_CIDRS: "127.0.0.1", LOG_LEVEL: "debug" });
  });

  it("does not override a value that is already set, even an empty one", () => {
    const env: NodeJS.ProcessEnv = { TRUSTED_PROXY_CIDRS: "", LOG_LEVEL: "warn" };
    loadDotenvEarly(env, dir);
    expect(env).toEqual({ TRUSTED_PROXY_CIDRS: "", LOG_LEVEL: "warn" });
  });

  it.each([{ VITEST: "true" }, { NODE_ENV: "test" }])("does nothing under %o", (marker) => {
    const env: NodeJS.ProcessEnv = { ...marker };
    loadDotenvEarly(env, dir);
    expect(env).toEqual(marker);
  });

  it("does nothing without a .env file", () => {
    const env: NodeJS.ProcessEnv = {};
    loadDotenvEarly(env, path.join(dir, "missing"));
    expect(env).toEqual({});
  });
});
