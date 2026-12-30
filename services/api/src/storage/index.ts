import type { FastifyInstance } from "fastify";
import { S3Provider } from "./s3-provider.js";
import { FolderProvider } from "./folder-provider.js";
import type { StorageProvider } from "./types.js";
import {
  lacksS3Bucket,
  MissingBucketError,
  resolveStorageSettings,
} from "../services/storage-settings.js";
import { getDb, getEncryption } from "../db/client.js";

export type { StorageProvider } from "./types.js";
export type { StorageStats } from "./types.js";
export { S3Provider } from "./s3-provider.js";
export { FolderProvider } from "./folder-provider.js";

/** Module-level singleton — dropped by `invalidateStorage()` on admin config change. */
let cachedProvider: StorageProvider | null = null;

/**
 * Return the live storage provider, building it from the DB-backed settings (with env
 * fallbacks) on first call and caching it until `invalidateStorage()` is called.
 *
 * Mirrors the `getMarketData()` lazy-singleton pattern in `services/market-data.ts`.
 * The Fastify app instance is required to read `app.config` for env defaults and
 * `app.db` / `app.encryption` for the DB-backed credential layer.
 *
 * Throws {@link MissingBucketError}, and caches nothing, when S3 is active without a bucket.
 */
export async function getStorageProvider(app: FastifyInstance): Promise<StorageProvider> {
  if (cachedProvider) return cachedProvider;

  const db = getDb();
  const encryption = getEncryption();
  const settings = await resolveStorageSettings(db, app.config, encryption, app.log);

  if (lacksS3Bucket(settings)) throw new MissingBucketError();

  let provider: StorageProvider;
  if (settings.activeProvider === "folder") {
    provider = new FolderProvider({
      basePath: settings.folder.folderPath,
      publicUrl: app.config.STORAGE_PUBLIC_URL,
      signingSecret: app.config.DB_ENCRYPTION_KEY,
      signedUrlTtl: settings.s3.signedUrlTtl, // reuse the TTL setting
    });
  } else {
    provider = new S3Provider({
      endpoint: settings.s3.endpoint,
      region: settings.s3.region,
      bucket: settings.s3.bucket,
      accessKeyId: settings.s3.accessKeyId,
      secretAccessKey: settings.s3.secretAccessKey,
      forcePathStyle: settings.s3.forcePathStyle,
      signedUrlTtl: settings.s3.signedUrlTtl,
    });
  }

  cachedProvider = provider;
  return provider;
}

/** Drop the cached provider so the next `getStorageProvider()` rebuilds from DB+env. */
export function invalidateStorage(): void {
  cachedProvider = null;
}
