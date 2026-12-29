import net from "node:net";

/**
 * No test may reach a real object store. test/setup.ts installs this in every test file: a
 * TCP connection to a hosted S3 backend is failed before the DNS lookup, so nothing is sent,
 * and the attempt is recorded so the test fails even when the code under test swallows the
 * error (storage deletes are best-effort). Local endpoints (MinIO) are not affected, and
 * neither is a child process.
 */
const HOSTED_S3 =
  /(^|\.)(amazonaws\.com(\.cn)?|r2\.cloudflarestorage\.com|supabase\.(co|in)|your-objectstorage\.com|digitaloceanspaces\.com|backblazeb2\.com|storage\.googleapis\.com)\.?$/i;

// On globalThis, so a second module instance in the same process shares one patch and list.
const state = globalThis as typeof globalThis & { __s3Guard?: { blocked: string[] } };

/** The host a `Socket.connect(...)` call is about to reach; undefined for an IPC pipe. */
function targetHost(args: unknown[]): string | undefined {
  // net.connect() hands over its arguments pre-normalised, as one [options, callback] array.
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === "object" && first !== null) {
    return (first as { host?: string }).host;
  }
  return typeof args[1] === "string" ? args[1] : undefined;
}

export function installS3Guard(): void {
  if (state.__s3Guard) return;
  const guard = (state.__s3Guard = { blocked: [] as string[] });
  const connect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const host = targetHost(args);
    if (!host || !HOSTED_S3.test(host)) return connect.apply(this, args);
    guard.blocked.push(host);
    process.nextTick(() => this.destroy(new Error(blockedMessage([host]))));
    return this;
  } as typeof net.Socket.prototype.connect;
}

export function blockedMessage(hosts: string[]): string {
  return (
    `Blocked a test from reaching real object storage (${[...new Set(hosts)].join(", ")}). ` +
    "Nothing was sent. Use the folder provider (the test default), inject a fake storage, " +
    "mock the S3 client, or point STORAGE_ENDPOINT at localhost."
  );
}

/** Hosts blocked since the last call. */
export function takeBlockedS3(): string[] {
  return state.__s3Guard?.blocked.splice(0) ?? [];
}
