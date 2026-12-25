// Boots the API for the auth e2e stack on an empty PGlite database: no seed, so the first-run
// "create your admin account" form appears. The server applies the migrations at startup.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { repoRoot, stackEnv, stateDir } from "./stack-env-auth.mjs";

rmSync(stateDir, { recursive: true, force: true });
rmSync(stackEnv.STORAGE_FOLDER_PATH, { recursive: true, force: true });

const server = spawn(path.join(repoRoot, "node_modules/.bin/tsx"), ["src/server.ts"], {
  cwd: path.join(repoRoot, "services/api"),
  env: { ...process.env, ...stackEnv },
  stdio: "inherit",
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.kill(sig));
server.on("exit", (code) => process.exit(code ?? 0));
