import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve workspace packages to their TS source so tests need no prior build.
    alias: {
      "@portfolio/schema": path.resolve(import.meta.dirname, "../schema/src/index.ts"),
    },
  },
  test: {
    globals: true,
    environment: "node",
    // PGlite (embedded Postgres) has a multi-second cold start, and replaying every
    // migration on a loaded host can outlast the 10 s default (services/api uses 30 s;
    // this file migrates in a hook, so it gets 60 s).
    // A timed-out beforeAll is worse than slow: afterAll then closes the client under
    // the running migrate, and the worker was seen spinning in PGlite's WASM for
    // over an hour instead of failing.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
