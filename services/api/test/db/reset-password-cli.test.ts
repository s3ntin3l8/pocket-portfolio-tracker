import { describe, it, expect } from "vitest";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tsxCli = require.resolve("tsx/cli");
const script = path.join(apiDir, "src/db/reset-password.ts");

/**
 * Run the CLI in a child process with the given local-auth env vars. The DB URL is cleared
 * so the guard under test is the last check before the CLI exits non-zero.
 */
async function runCli(env: Record<string, string>): Promise<{
  code: number | string | undefined;
  stderr: string;
}> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.AUTH_LOCAL_SECRET;
  delete childEnv.AUTH_LOCAL_SECRET_FILE;
  delete childEnv.DATABASE_URL;
  Object.assign(childEnv, env);
  try {
    const res = await execFileAsync(process.execPath, [tsxCli, script, "user@example.com"], {
      cwd: apiDir,
      env: childEnv,
    });
    return { code: 0, stderr: res.stderr };
  } catch (err) {
    const failure = err as { code?: number | string; stderr?: string };
    return { code: failure.code ?? "unknown", stderr: failure.stderr ?? "" };
  }
}

describe("reset-password CLI", () => {
  it("refuses to run when local sign-in has no secret", async () => {
    const res = await runCli({});
    expect(res.code).not.toBe(0);
    expect(res.stderr).toContain("AUTH_LOCAL_SECRET");
  });

  it("accepts AUTH_LOCAL_SECRET_FILE without AUTH_LOCAL_SECRET", async () => {
    const res = await runCli({ AUTH_LOCAL_SECRET_FILE: "/run/secrets/auth-local-secret" });
    expect(res.code).not.toBe(0);
    expect(res.stderr).toContain("DATABASE_URL is not set");
    expect(res.stderr).not.toContain("AUTH_LOCAL_SECRET");
  });
});
