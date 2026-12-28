import { createHash } from "node:crypto";

export const VERIFIED_CREDENTIAL_TTL_MS = 60 * 60 * 1000;
export const VERIFIED_CREDENTIAL_MAX_ENTRIES = 10_000;

/** SHA-256 (hex) of a raw `Authorization` header value. */
export function credentialHash(header: string): string {
  return createHash("sha256").update(header).digest("hex");
}

/**
 * The credentials that have authenticated successfully, so the rate limiter may give each its
 * own bucket. Holds hashes only, in memory, bounded in age and in number.
 */
export class VerifiedCredentials {
  // Hash → expiry. Every `add` re-inserts, so the first entry is always the oldest.
  private readonly expiresAt = new Map<string, number>();

  constructor(
    private readonly ttlMs = VERIFIED_CREDENTIAL_TTL_MS,
    private readonly maxEntries = VERIFIED_CREDENTIAL_MAX_ENTRIES,
  ) {}

  add(header: string): void {
    const hash = credentialHash(header);
    this.expiresAt.delete(hash);
    this.expiresAt.set(hash, Date.now() + this.ttlMs);
    if (this.expiresAt.size > this.maxEntries) {
      this.expiresAt.delete(this.expiresAt.keys().next().value!);
    }
  }

  has(hash: string): boolean {
    const expiry = this.expiresAt.get(hash);
    if (expiry === undefined) return false;
    if (expiry > Date.now()) return true;
    this.expiresAt.delete(hash);
    return false;
  }
}
