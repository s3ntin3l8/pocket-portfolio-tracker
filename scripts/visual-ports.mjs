#!/usr/bin/env node
/**
 * Gives a visual-kit run its own demo ports, so checks in parallel worktrees do not collide.
 *
 *   node scripts/visual-ports.mjs visual/.kit/run.sh check …   (what `make visual-check` runs)
 *
 * VISUAL_WEB_PORT / VISUAL_API_PORT fix a port; an unset one takes today's default (3915 / 3910),
 * or the next free one when that is taken. The demo reads them as DEMO_WEB_PORT / DEMO_API_PORT.
 * The kit reads the web URL from its scenes file only, so a non-default web port runs it with a
 * gitignored copy of that file next to the original (VISUAL_CONFIG); the default leaves it alone.
 *
 * Node builtins only: this runs before anything installed the dependencies.
 */
import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { constants } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assertPortsFree } from "./demo/env.mjs";

export const DEFAULT_PORTS = { web: 3915, api: 3910 };
const STEP = 10;
const TRIES = 50;
/** Ports in the scanned range that browsers and Node's fetch refuse to connect to. */
const BLOCKED = new Set([4045, 4190]);

/** The loopback port held as the lock for a demo port. */
export const lockPort = (port) => ((port + 20_000 - 1024) % (65_536 - 1024)) + 1024;

/**
 * Claim `port` for as long as this process lives, or return null. Probing alone is not enough: the
 * demo listens only after its build and seed, so two runs started together would both see the port
 * free. Binding the lock port is atomic, and the OS drops it when the process dies.
 */
export async function claimPort(port) {
  const lock = net.createServer((socket) => socket.destroy());
  const bound = await new Promise((resolve) => {
    lock.once("error", () => resolve(false));
    lock.listen(lockPort(port), "127.0.0.1", () => resolve(true));
  });
  if (!bound) return null;
  lock.unref();
  const release = () => new Promise((resolve) => lock.close(resolve));
  try {
    await assertPortsFree([port]);
  } catch {
    await release();
    return null;
  }
  return release;
}

function parsePort(name, value) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535)
    throw new Error(`${name} must be a port from 1 to 65535, got "${value}"`);
  return port;
}

/** Claim the web and API ports. A port set in `env` is used or refused, never replaced. */
export async function claimPorts(env = process.env, claim = claimPort) {
  const fixed = {};
  for (const [key, name] of [
    ["web", "VISUAL_WEB_PORT"],
    ["api", "VISUAL_API_PORT"],
  ])
    if (env[name]) fixed[key] = parsePort(name, env[name]);
  if (fixed.web !== undefined && fixed.web === fixed.api)
    throw new Error(`VISUAL_WEB_PORT and VISUAL_API_PORT are both ${fixed.web}`);

  const releases = [];
  const ports = {};
  const release = async () => {
    for (const free of releases.splice(0)) await free();
  };
  try {
    // Fixed ports first, so a scanned one cannot take the other's.
    const order = fixed.api !== undefined ? ["api", "web"] : ["web", "api"];
    for (const key of order) {
      const candidates =
        fixed[key] !== undefined
          ? [fixed[key]]
          : Array.from({ length: TRIES }, (_, i) => DEFAULT_PORTS[key] + i * STEP).filter(
              (port) => !BLOCKED.has(port) && !Object.values(fixed).includes(port),
            );
      for (const port of candidates) {
        const free = await claim(port);
        if (!free) continue;
        releases.push(free);
        ports[key] = port;
        break;
      }
      if (ports[key] === undefined)
        throw new Error(
          fixed[key] !== undefined
            ? `port ${fixed[key]} (VISUAL_${key.toUpperCase()}_PORT) is already in use`
            : `no free ${key} port found from ${DEFAULT_PORTS[key]} up`,
        );
    }
  } catch (err) {
    await release();
    throw err;
  }
  return { ...ports, release };
}

/**
 * A copy of the scenes file with the demo's web port swapped, beside the original: the kit looks
 * for hooks.mjs, host-hooks.sh and baselines in the config's own folder.
 */
export function writePortConfig(configPath, webPort) {
  const cfg = JSON.parse(readFileSync(configPath, "utf8"));
  const url = new URL(cfg.demo.url);
  url.port = String(webPort);
  cfg.demo.url = url.toString().replace(/\/$/, "");
  const file = path.join(path.dirname(configPath), `.scenes-ports-${webPort}.json`);
  writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
  return file;
}

/** Run `command` with its own ports and resolve with its exit code. */
export async function runWithPorts([command, ...args], env = process.env, claim = claimPort) {
  const { web, api, release } = await claimPorts(env, claim);
  const childEnv = { ...env, DEMO_WEB_PORT: String(web), DEMO_API_PORT: String(api) };
  let generated;
  // A terminal Ctrl-C reaches the child by itself, and a second SIGINT would cut its cleanup
  // short: only stay alive for it. SIGTERM is sent to one process, so pass it on.
  let child;
  const onInt = () => {};
  const onTerm = () => child?.kill("SIGTERM");
  try {
    if (web !== DEFAULT_PORTS.web) {
      generated = writePortConfig(env.VISUAL_CONFIG || "visual/scenes.json", web);
      childEnv.VISUAL_CONFIG = generated;
    }
    console.log(`[visual-ports] demo web port ${web}, API port ${api}`);
    process.on("SIGINT", onInt);
    process.on("SIGTERM", onTerm);
    return await new Promise((resolve, reject) => {
      child = spawn(command, args, { stdio: "inherit", env: childEnv });
      child.once("error", reject);
      child.once("exit", (code, signal) => resolve(code ?? 128 + constants.signals[signal]));
    });
  } finally {
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
    if (generated) rmSync(generated, { force: true });
    await release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runWithPorts(process.argv.slice(2));
  } catch (err) {
    console.error(`[visual-ports] ${err.message}`);
    process.exitCode = 1;
  }
}
