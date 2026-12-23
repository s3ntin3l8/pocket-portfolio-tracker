import type {
  AdminProvider,
  AdminAiResponse,
  AdminStats,
  AdminUser,
  AdminJobsResponse,
  ImportStrategy,
  AdminStorageResponse,
  AdminProvidersResponse,
  AdminUnmappedEventTypes,
} from "@portfolio/api-client";
import { getServerApi } from "./_shared";

export async function loadAdminProviders(): Promise<
  | { status: "ok"; providers: AdminProvider[]; encryptionEnabled: boolean }
  | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const { providers, encryptionEnabled } = await api.getAdminProviders();
    return { status: "ok", providers, encryptionEnabled };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminStats(): Promise<
  { status: "ok"; stats: AdminStats } | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const stats = await api.getAdminStats();
    return { status: "ok", stats };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminUsers(): Promise<
  { status: "ok"; users: AdminUser[] } | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const users = await api.getAdminUsers();
    return { status: "ok", users };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminStorageProviders(): Promise<
  { status: "ok"; storage: AdminStorageResponse } | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const storage = await api.getAdminStorageProviders();
    return { status: "ok", storage };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminJobs(): Promise<
  ({ status: "ok" } & AdminJobsResponse) | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const data = await api.getAdminJobs();
    return { status: "ok", ...data };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminAi(): Promise<
  ({ status: "ok" } & AdminAiResponse) | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    return { status: "ok", ...(await api.getAdminAi()) };
  } catch {
    return { status: "unavailable" };
  }
}

export async function loadAdminImportSettings(): Promise<
  { status: "ok"; strategy: ImportStrategy } | { status: "unavailable" }
> {
  const api = await getServerApi();
  if (!api) return { status: "unavailable" };
  try {
    const { strategy } = await api.getAdminImportSettings();
    return { status: "ok", strategy };
  } catch {
    return { status: "unavailable" };
  }
}

/** One admin data source: loaded, failed, or not needed on this route. */
export type AdminLoaded<T> =
  { status: "ok"; data: T } | { status: "unavailable" } | { status: "skipped" };

export type AdminSection = "jobs" | "market" | "ai" | "storage" | "users";

export interface AdminPageData {
  /** The server's now (ISO): every derived time on the page is relative to it. */
  now: string;
  /** True when `now` is pinned by `DEMO_NOW` so the client should not tick it forward. */
  nowPinned?: boolean;
  jobs: AdminLoaded<AdminJobsResponse>;
  unmapped: AdminUnmappedEventTypes[];
  providers: AdminLoaded<AdminProvidersResponse>;
  ai: AdminLoaded<AdminAiResponse>;
  importStrategy: AdminLoaded<ImportStrategy>;
  stats: AdminLoaded<AdminStats>;
  storage: AdminLoaded<AdminStorageResponse>;
  users: AdminLoaded<AdminUser[]>;
}

const SKIPPED = { status: "skipped" } as const;

async function attempt<T>(load: () => Promise<T>): Promise<AdminLoaded<T>> {
  try {
    return { status: "ok", data: await load() };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * The server's "now" for Admin page renders and Settings' Server status. When `DEMO_NOW` is set
 * (the demo harness), pin to it instead of reading the ticking demo clock (and mark it pinned so
 * the client skips its minute tick) so the jobs timeline and relative times stay deterministic
 * across captures.
 */
export function serverNow(): { now: string; nowPinned: boolean } {
  const demoNow = process.env.DEMO_NOW;
  if (demoNow) {
    const parsed = Date.parse(demoNow);
    if (!Number.isNaN(parsed)) return { now: new Date(parsed).toISOString(), nowPinned: true };
  }
  return { now: new Date().toISOString(), nowPinned: false };
}

/**
 * Everything the Admin page needs, each source on its own so one failing leaves the rest of the
 * page working. The overview (`section` undefined) loads all of it; a phone sub-page only its
 * own section's data (the API's rate limit is shared by every request of a page load).
 */
export async function loadAdminPage(section?: AdminSection): Promise<AdminPageData> {
  const api = await getServerApi();
  const want = (s: AdminSection) => section === undefined || section === s;
  const run = <T>(on: boolean, load: () => Promise<T>): Promise<AdminLoaded<T>> =>
    !on
      ? Promise.resolve(SKIPPED)
      : api
        ? attempt(load)
        : Promise.resolve({ status: "unavailable" });
  const [jobs, unmapped, providers, ai, importStrategy, stats, storage, users] = await Promise.all([
    run(want("jobs"), () => api!.getAdminJobs()),
    section === undefined && api
      ? api.getAdminUnmappedEventTypes().catch(() => [] as AdminUnmappedEventTypes[])
      : Promise.resolve([] as AdminUnmappedEventTypes[]),
    run(want("market"), () => api!.getAdminProviders()),
    run(want("ai"), () => api!.getAdminAi()),
    run(want("ai"), async () => (await api!.getAdminImportSettings()).strategy),
    run(want("storage"), () => api!.getAdminStats()),
    run(want("storage"), () => api!.getAdminStorageProviders()),
    run(want("users"), () => api!.getAdminUsers()),
  ]);
  const { now, nowPinned } = serverNow();
  return {
    now,
    nowPinned,
    jobs,
    unmapped,
    providers,
    ai,
    importStrategy,
    stats,
    storage,
    users,
  };
}
