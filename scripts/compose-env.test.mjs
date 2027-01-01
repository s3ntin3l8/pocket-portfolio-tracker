import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

/** The `volumes:` entries of the `api` service, as written. */
function apiVolumes(file) {
  const entries = [];
  let service = null;
  let inVolumes = false;
  for (const line of read(file).split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= 2) service = indent === 2 ? line.trim() : null;
    if (indent <= 4) inVolumes = service === "api:" && line.trim() === "volumes:";
    else if (inVolumes) {
      const [, value] = /^ {6}- (.*)$/.exec(line) ?? [];
      if (value) entries.push(value.trim());
    }
  }
  return entries;
}

/** The entries of the top-level `volumes:` block, as { name: [child lines] }. */
function topLevelVolumes(file) {
  const volumes = {};
  let current = null;
  let inVolumes = false;
  for (const line of read(file).split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inVolumes = line.trim() === "volumes:";
      current = null;
    } else if (inVolumes && indent === 2) {
      const [, name] = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line) ?? [];
      current = name ?? null;
      if (current) volumes[current] = [];
    } else if (inVolumes && current) {
      volumes[current].push(line.trim());
    }
  }
  return volumes;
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
    expect(apiVolumes("docker-compose.prod.yml")).toContain("apistorage:/app/storage");
    const volumes = topLevelVolumes("docker-compose.prod.yml");
    expect(volumes).toHaveProperty("apistorage");
    expect(volumes.apistorage?.some((line) => /^name\s*:/.test(line))).toBe(false);
  });

  it("forwards the overrides and tuning to the dev stack's api service", () => {
    expect(apiEnvironment("docker-compose.yml")).toMatchObject({
      ...passThrough(OVERRIDES),
      ...TUNING,
    });
  });
});

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROD_TARGETS = ["prod", "prod-build", "prod-down", "prod-logs", "prod-ps"];
const stripComments = (text) => text.replace(/^\s*#.*\r?$/gm, "");

/** The standalone `docker compose` commands `make -n <target>` would run. */
function prodComposeCommands(target, selfhost) {
  const out = execFileSync("make", ["-n", target], {
    cwd: ROOT,
    env: { ...process.env, SELFHOST: selfhost },
    encoding: "utf8",
  });
  return out
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line.startsWith("docker compose "));
}

describe("self-hosted Postgres add-on", () => {
  it("has no top-level name, publishes no ports, and keeps postgres on backend only", () => {
    const yaml = stripComments(read("docker-compose.selfhost.yml"));
    expect(yaml).not.toMatch(/^name:/m);
    expect(yaml).not.toMatch(/^\s*ports:/m);
    const postgres = /^ {2}postgres:\r?\n((?: {4}.*\r?\n|\r?\n)*)/m.exec(yaml)?.[1] ?? "";
    expect(postgres).toMatch(/^ {4}networks:\r?\n/m);
    const networks = /^ {4}networks:\r?\n((?: {6}- .*\r?\n)+)/m.exec(postgres)?.[1] ?? "";
    expect(
      networks
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ).toEqual(["- backend"]);
  });

  it("is layered by SELFHOST=1 on every prod target and never without it", () => {
    for (const target of PROD_TARGETS) {
      const base = prodComposeCommands(target, "");
      const layered = prodComposeCommands(target, "1");
      expect(base.length, target).toBeGreaterThan(0);
      expect(layered, target).toHaveLength(base.length);
      base.forEach((command, i) => {
        expect(command, target).not.toContain("docker-compose.selfhost.yml");
        const tokens = layered[i].split(" ");
        const at = tokens.findIndex(
          (token, j) => token === "-f" && tokens[j + 1] === "docker-compose.selfhost.yml",
        );
        expect(at, target).toBeGreaterThan(0);
        expect(tokens.indexOf("docker-compose.prod.yml"), target).toBeLessThan(at);
        expect(tokens.indexOf("--env-file"), target).toBeGreaterThan(at);
        const without = tokens.slice();
        without.splice(at, 2);
        expect(without.join(" "), target).toBe(command);
      });
    }
  });
});
