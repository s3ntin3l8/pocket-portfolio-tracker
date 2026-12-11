import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPort, claimPorts, lockPort, runWithPorts, writePortConfig } from "./visual-ports.mjs";

/** A claim that treats `taken` as in use and remembers what it handed out. */
const fakeClaim = (...taken) => {
  const held = new Set(taken);
  return async (port) => {
    if (held.has(port)) return null;
    held.add(port);
    return async () => void held.delete(port);
  };
};

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const dirs = [];
const scenes = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "visual-ports-"));
  dirs.push(dir);
  const file = path.join(dir, "scenes.json");
  writeFileSync(file, JSON.stringify({ demo: { url: "http://localhost:3915" }, scenes: [] }));
  return file;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("claimPorts", () => {
  it("takes the defaults when they are free", async () => {
    expect(await claimPorts({}, fakeClaim())).toMatchObject({ web: 3915, api: 3910 });
  });

  it("scans upward when the defaults are taken", async () => {
    const claim = fakeClaim(3915, 3910, 3920);
    expect(await claimPorts({}, claim)).toMatchObject({ web: 3925, api: 3930 });
  });

  it("gives a second run another pair, and the first pair back after release", async () => {
    const claim = fakeClaim();
    const first = await claimPorts({}, claim);
    expect(await claimPorts({}, claim)).toMatchObject({ web: 3925, api: 3920 });
    await first.release();
    expect(await claimPorts({}, claim)).toMatchObject({ web: 3915, api: 3910 });
  });

  it("uses the variables as given", async () => {
    const env = { VISUAL_WEB_PORT: "4100", VISUAL_API_PORT: "4101" };
    expect(await claimPorts(env, fakeClaim())).toMatchObject({ web: 4100, api: 4101 });
  });

  it("does not scan a port the other variable holds", async () => {
    const env = { VISUAL_API_PORT: "3915" };
    expect(await claimPorts(env, fakeClaim())).toMatchObject({ web: 3925, api: 3915 });
  });

  it("refuses a taken variable port instead of replacing it", async () => {
    const claim = fakeClaim(4100);
    await expect(claimPorts({ VISUAL_WEB_PORT: "4100" }, claim)).rejects.toThrow(
      "port 4100 (VISUAL_WEB_PORT) is already in use",
    );
  });

  it.each(["x", "0", "70000", "39.5"])("rejects the port %s", async (value) => {
    await expect(claimPorts({ VISUAL_API_PORT: value }, fakeClaim())).rejects.toThrow(
      "VISUAL_API_PORT must be a port",
    );
  });

  it("rejects one port for both", async () => {
    const env = { VISUAL_WEB_PORT: "4100", VISUAL_API_PORT: "4100" };
    await expect(claimPorts(env, fakeClaim())).rejects.toThrow("both 4100");
  });
});

describe("claimPort", () => {
  it("holds a port against a second claim before anything listens on it", async () => {
    const port = await freePort();
    const release = await claimPort(port);
    expect(release).toBeTypeOf("function");
    expect(await claimPort(port)).toBeNull();
    await release();
    const again = await claimPort(port);
    expect(again).toBeTypeOf("function");
    await again();
  });

  it("refuses a port something listens on, and drops its lock", async () => {
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    expect(await claimPort(port)).toBeNull();
    await new Promise((resolve) => server.close(resolve));
    const release = await claimPort(port);
    expect(release).toBeTypeOf("function");
    await release();
  });

  it("keeps the lock port in range", () => {
    expect(lockPort(3910)).toBe(23_910);
    expect(lockPort(65_535)).toBeGreaterThanOrEqual(1024);
    expect(lockPort(65_535)).toBeLessThanOrEqual(65_535);
  });
});

describe("writePortConfig", () => {
  it("writes a copy with the new port beside the original", () => {
    const source = scenes();
    const before = readFileSync(source, "utf8");
    const file = writePortConfig(source, 3925);
    expect(path.dirname(file)).toBe(path.dirname(source));
    expect(JSON.parse(readFileSync(file, "utf8")).demo.url).toBe("http://localhost:3925");
    expect(readFileSync(source, "utf8")).toBe(before);
  });
});

describe("runWithPorts", () => {
  /** A child that records what it was given, then exits with `code`. */
  const child = (out, code = 0) => [
    process.execPath,
    "-e",
    `const fs = require("fs");
     const { DEMO_WEB_PORT: web, DEMO_API_PORT: api, VISUAL_CONFIG: config = "" } = process.env;
     const url = config && JSON.parse(fs.readFileSync(config, "utf8")).demo.url;
     fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify({ web, api, config, url }));
     process.exit(${code});`,
  ];

  it("passes the ports and a generated config, then removes it", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const source = scenes();
    const out = path.join(path.dirname(source), "seen.json");
    const web = await freePort();
    const api = await freePort();
    const env = {
      VISUAL_CONFIG: source,
      VISUAL_WEB_PORT: String(web),
      VISUAL_API_PORT: String(api),
    };
    expect(await runWithPorts(child(out, 4), env)).toBe(4);
    const seen = JSON.parse(readFileSync(out, "utf8"));
    expect(seen).toMatchObject({
      web: String(web),
      api: String(api),
      url: `http://localhost:${web}`,
    });
    expect(existsSync(seen.config)).toBe(false);
  });

  it("leaves the scenes file alone on the default web port", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const out = path.join(path.dirname(scenes()), "seen.json");
    expect(await runWithPorts(child(out), { VISUAL_WEB_PORT: "3915" }, fakeClaim())).toBe(0);
    expect(JSON.parse(readFileSync(out, "utf8"))).toMatchObject({ web: "3915", config: "" });
  });
});
