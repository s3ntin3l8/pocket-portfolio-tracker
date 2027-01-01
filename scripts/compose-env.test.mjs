import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The compose files list the API's variables one by one (no `env_file:`), so a variable
// missing from a list never reaches the container, whatever the .env file says.

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** The `environment:` entries of the `api` service, as { NAME: value }. */
function apiEnvironment(file) {
  const entries = {};
  let service = null;
  let inEnvironment = false;
  for (const line of read(file).split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= 2) service = indent === 2 ? line.trim() : null;
    if (indent <= 4) inEnvironment = service === "api:" && line.trim() === "environment:";
    else if (inEnvironment) {
      const [, name, value] = /^ {6}([A-Z0-9_]+):\s*(.*)$/.exec(line) ?? [];
      if (name) entries[name] = value;
    }
  }
  return entries;
}

const OVERRIDES = [
  "FX_BASE_URL",
  "FX_PROVIDER",
  "NAV_BASE_URL",
  "ANTAM_BUYBACK_URL",
  "GALERI24_BUYBACK_URL",
  "UBS_BUYBACK_URL",
  "OLLAMA_VISION_MODEL",
];

const MARKET_DATA_KEYS = [
  "TWELVEDATA_API_KEY",
  "GOLDAPI_KEY",
  "OPENFIGI_API_KEY",
  "EODHD_API_KEY",
  "COINGECKO_API_KEY",
];

const TUNING = {
  LOG_LEVEL: "${LOG_LEVEL:-info}",
  MARKET_DATA_TTL_MS: "${MARKET_DATA_TTL_MS:-900000}",
  RATE_LIMIT_MAX: "${RATE_LIMIT_MAX:-600}",
  RATE_LIMIT_WINDOW: "${RATE_LIMIT_WINDOW:-1 minute}",
};

const passThrough = (names) => Object.fromEntries(names.map((name) => [name, `\${${name}:-}`]));

describe("compose API environment", () => {
  it.each([...OVERRIDES, ...MARKET_DATA_KEYS, ...Object.keys(TUNING)])(
    ".env.example documents %s",
    (name) => {
      expect(read(".env.example")).toMatch(new RegExp(`^(# )?${name}=`, "m"));
    },
  );

  it("forwards the documented variables to the production api service", () => {
    const names = [...OVERRIDES, ...MARKET_DATA_KEYS];
    expect(apiEnvironment("docker-compose.prod.yml")).toMatchObject({
      ...passThrough(names),
      ...TUNING,
    });
  });

  it("forwards the storage settings to the production api service and mounts the volume", () => {
    expect(apiEnvironment("docker-compose.prod.yml")).toMatchObject({
      STORAGE_PROVIDER: "${STORAGE_PROVIDER:-s3}",
      STORAGE_FOLDER_PATH: "${STORAGE_FOLDER_PATH:-/app/storage}",
      STORAGE_PUBLIC_URL: "${STORAGE_PUBLIC_URL:-/api/backend}",
    });
    expect(read("docker-compose.prod.yml")).toMatch(/^ {6}- apistorage:\/app\/storage\r?$/m);
  });

  it("forwards the overrides and tuning to the dev stack's api service", () => {
    expect(apiEnvironment("docker-compose.yml")).toMatchObject({
      ...passThrough(OVERRIDES),
      ...TUNING,
    });
  });
});
