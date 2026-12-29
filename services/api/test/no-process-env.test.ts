import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

// Config is read from `app.config` (AGENTS.md). A file may read the environment itself only
// for the reason given here; add a setting to plugins/env.ts rather than a file to this list.
const ALLOWED: Record<string, string> = {
  "plugins/env.ts": "builds the typed config from the environment",
  "app.ts": "logger bootstrap (LOG_LEVEL, LOG_DIR, TRUSTED_PROXY_CIDRS) before the env plugin",
  "plugins/logging.ts": "documents the bootstrap LOG_LEVEL it reconciles",
  "db/client.ts": "database URL for callers without an app",
  "db/migrate.ts": "standalone migration script",
  "db/reset-password.ts": "standalone password reset CLI",
  "db/seed-demo.ts": "seed script options",
  "db/seed-demo/context.ts": "seed script option (SEED_DEMO_EMAIL)",
  "lib/subprocess-env.ts": "builds the allow-listed environment of child processes",
  "lib/valuation-now.ts": "demo clock, also used without an app",
  "services/chat/demo-stub.ts": "demo-only switch, checked before the app is built",
  "services/market-data/demo-stub.ts": "demo-only switch, checked before the app is built",
  "services/ai/registry.ts": "AI provider keys and seeds, read through its env() helper",
};

// Allowed in any file: the hermetic-test guard.
const TEST_GUARD = /process\.env\.NODE_ENV [!=]== "test"/g;

const readsEnv = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.split(path.sep).join("/"))
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .filter((f) =>
    readFileSync(path.join(SRC, f), "utf8").replace(TEST_GUARD, "").includes("process.env"),
  );

describe("process.env use in services/api/src", () => {
  it("happens only in the allow-listed files", () => {
    expect(readsEnv.filter((f) => !(f in ALLOWED))).toEqual([]);
  });

  it("has no stale allow-list entry", () => {
    expect(Object.keys(ALLOWED).filter((f) => !readsEnv.includes(f))).toEqual([]);
  });
});
