// Shared by playwright.auth.config.ts and start-api-auth.mjs: the env of the second e2e stack,
// with local email/password auth, no DEV_AUTH_TOKEN bypass and an empty database. Separate
// state and ports from stack-env.mjs.
import path from "node:path";
import { repoRoot } from "./stack-env.mjs";

export { repoRoot };

export const apiPort = Number(process.env.E2E_AUTH_API_PORT ?? 3111);
export const webPort = Number(process.env.E2E_AUTH_WEB_PORT ?? 3115);
export const webUrl = `http://localhost:${webPort}`;

export const stateDir = path.join(repoRoot, ".pglite-e2e-auth");

export const stackEnv = {
  NODE_ENV: "development",
  LOG_LEVEL: "warn",
  PORT: String(apiPort),
  DATABASE_URL: `pglite://${stateDir}`,
  STORAGE_PROVIDER: "folder",
  STORAGE_FOLDER_PATH: path.join(repoRoot, ".storage-e2e-auth"),
  // Set empty rather than left out: neither a developer's .env nor the shell may turn the
  // bypass or Authentik on (both .env loaders keep a variable that is already set).
  DEV_AUTH_TOKEN: "",
  AUTHENTIK_ISSUER: "",
  AUTH_LOCAL_SECRET: "e2e-only-local-auth-secret-not-a-secret", // pragma: allowlist secret
  API_URL: `http://localhost:${apiPort}`,
  AUTH_URL: webUrl,
  // Its own value: cookies are shared across ports, so the other stack's must not be accepted.
  AUTH_SECRET: "e2e-only-auth-stack-cookie-secret-not-a-secret", // pragma: allowlist secret
  RATE_LIMIT_MAX: "100000",
  CHAT_PROVIDER: "",
};
