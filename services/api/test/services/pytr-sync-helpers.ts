import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { users, portfolios, trConnections, transactions } from "@portfolio/db";
import { getDb } from "../../src/db/client.js";
import { EncryptionService } from "../../src/services/encryption.js";
import { type PytrRunner } from "../../src/services/pytr/runner.js";
import type { StorageProvider } from "../../src/storage/types.js";

export const enc = new EncryptionService({ key: crypto.randomBytes(32).toString("base64url") });

// A mock runner whose export() is set per test — no Python, no network.
export function runnerWith(
  exportImpl: PytrRunner["export"],
  downloadImpl?: PytrRunner["downloadDocuments"],
): PytrRunner {
  return {
    export: exportImpl,
    downloadDocuments: downloadImpl ?? (async () => ({ docs: new Map(), failures: [] })),
  } as unknown as PytrRunner;
}

/** In-memory storage tracking put/delete calls. */
export function makeTrackingStorage(): StorageProvider & {
  puts: string[];
  deletes: string[];
  data: Map<string, Buffer>;
} {
  const puts: string[] = [];
  const deletes: string[] = [];
  const data = new Map<string, Buffer>();
  return {
    puts,
    deletes,
    data,
    put: async (key, body) => {
      puts.push(key);
      data.set(key, body instanceof Buffer ? body : Buffer.from("bytes"));
    },
    getSignedUrl: async (key) => `https://fake.storage/${key}?sig=test`,
    delete: async (key) => {
      deletes.push(key);
      data.delete(key);
    },
    exists: async (key) => data.has(key),
    get: async (key) => data.get(key) ?? null,
    move: async (src: string, dest: string) => {
      const buf = data.get(src);
      if (buf) {
        data.set(dest, buf);
        data.delete(src);
      }
    },
  };
}

export const EVENTS = [
  {
    id: "tr-1",
    timestamp: "2026-03-01T10:00:00.000Z",
    eventType: "ORDER_EXECUTED",
    amount: -1000,
    shares: 10,
    isin: "DE0007236101",
    currency: "EUR",
  },
  {
    id: "tr-2",
    timestamp: "2026-03-02T10:00:00.000Z",
    eventType: "PAYMENT_INBOUND",
    amount: 500,
    currency: "EUR",
  },
  {
    id: "tr-3",
    timestamp: "2026-03-03T10:00:00.000Z",
    eventType: "MYSTERY",
    amount: 1,
    currency: "EUR",
  },
];

/** Read the externalIds of the draft transactions materialized for a portfolio (sorted). */
export async function draftTxIds(portfolioId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ ext: transactions.externalId })
    .from(transactions)
    .where(and(eq(transactions.portfolioId, portfolioId), eq(transactions.status, "draft")));
  return rows
    .map((r) => r.ext)
    .filter((x): x is string => Boolean(x))
    .sort();
}

export async function makeConnection(suffix: string, cashCounted = true) {
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({ authSub: `tr-sync|${suffix}`, email: `${suffix}@example.com` })
    .returning();
  // Default to a cash-INSIDE (savings) portfolio so the generic plumbing tests import every
  // cash movement (deposits/withdrawals) as before issue #326. Boundary-specific behavior is
  // exercised by the dedicated cash-inside/cash-outside tests, which pass cashCounted=false.
  const [pf] = await db
    .insert(portfolios)
    .values({ userId: user.id, name: "TR", baseCurrency: "EUR", cashCounted })
    .returning();
  const [conn] = await db
    .insert(trConnections)
    .values({
      userId: user.id,
      portfolioId: pf.id,
      phoneEnc: enc.encryptString("+4915112345678"),
      pinEnc: enc.encryptString("1234"),
      sessionEnc: enc.encryptString("OLD_JAR"),
      status: "connected",
    })
    .returning();
  return conn;
}
