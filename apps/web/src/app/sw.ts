import type { HandlerDidErrorCallbackParam, PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, NetworkOnly, Serwist } from "serwist";
import { resolveLocalePrefix } from "./sw-locale";
import { routing } from "../i18n/routing";

// `__SW_MANIFEST` is injected by @serwist/next at build time (the app-shell precache
// list). Financial data is NOT cached here: `defaultCache` only matches same-origin
// Next assets/navigations, and the Fastify API is a different origin, so API reads
// always hit the network (fresh online, "unavailable" card offline).
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Cache + key prefix the Web Share Target stashes shared files under. The transactions
// page (`?shared=1`) reads them back out, then deletes them. See `share_target` in the manifest.
export const SHARE_CACHE = "share-target";
export const SHARE_KEY_PREFIX = "/shared-file/";
export const PUBLIC_STATIC_CACHE = "public-static-v1";

// Drop runtime caches created by older workers (which cached personalized pages) as
// soon as this worker activates. The precache contains only build-time public assets.
self.addEventListener("activate", (event: ExtendableEvent) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== PUBLIC_STATIC_CACHE && !name.startsWith("serwist-precache"))
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

// Web Share Target: Android delivers shared files as a multipart POST to
// `/share-target` (no server route can receive it in a static/SSR app, so the SW does).
// Stash the files in the Cache and redirect to /transactions, where the Add-transaction
// menu auto-opens the import sheet and picks them up.
self.addEventListener("fetch", (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.pathname !== "/share-target") return;

  event.respondWith(
    (async () => {
      // Read the active locale from the NEXT_LOCALE cookie (set by next-intl's middleware).
      // The share-target POST comes from the OS, so the cookie should be present on the
      // request.
      const cookieHeader = event.request.headers.get("cookie") ?? "";
      const localePrefix = resolveLocalePrefix(cookieHeader);

      try {
        const form = await event.request.formData();
        // Accept both the current `files` field and the legacy `image` field so an
        // installed WebAPK with the old manifest keeps working until it updates.
        const rawFiles = [...form.getAll("files"), ...form.getAll("image")];
        const files = rawFiles.filter(
          (entry): entry is File => entry instanceof Blob && entry.size > 0,
        );
        if (files.length > 0) {
          const cache = await caches.open(SHARE_CACHE);
          const staleKeys = await cache.keys();
          await Promise.all(staleKeys.map((key) => cache.delete(key)));
          await Promise.all(
            files.map((file, index) => {
              const headers: Record<string, string> = {
                "content-type": file.type || "application/octet-stream",
              };
              if (file.name) headers["x-filename"] = encodeURIComponent(file.name);
              return cache.put(`${SHARE_KEY_PREFIX}${index}`, new Response(file, { headers }));
            }),
          );
          return Response.redirect(`${localePrefix}/transactions?shared=1`, 303);
        }
      } catch {
        // Fall through to a plain redirect so the user still lands on the transactions page.
      }
      return Response.redirect(`${localePrefix}/transactions`, 303);
    })(),
  );
});

// Web Push (see docs/notifications.md). The payload is JSON the API built; `url` is a
// same-origin path it already validated, re-checked here because a click navigates to it.
self.addEventListener("push", (event: PushEvent) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // A non-JSON payload still gets a generic notification below.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Pocket", {
      body: data.body,
      tag: data.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const raw = (event.notification.data as { url?: string } | undefined)?.url;
  const path =
    raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") ? raw : "/";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => "focus" in w);
      if (open) {
        await open.focus();
        if ("navigate" in open) await (open as WindowClient).navigate(target).catch(() => null);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // A new SW parks in "waiting" instead of activating immediately, so PwaUpdater can
  // detect it and prompt the user to reload rather than swapping the app out from under
  // them silently. It only activates once `messageSkipWaiting()` is sent (from the
  // toast's "Reload" action) — Serwist's `addEventListeners()` below wires up the
  // `SKIP_WAITING` message listener that triggers `self.skipWaiting()`.
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  // Only immutable Next build assets are cached at runtime. Pages, RSC payloads, auth,
  // and API responses can contain account data, so they always go to the network.
  runtimeCaching: [
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({
        cacheName: PUBLIC_STATIC_CACHE,
        // Hashed chunks from every past deploy would otherwise pile up forever.
        plugins: [new ExpirationPlugin({ maxEntries: 200 })],
      }),
    },
    {
      matcher: ({ sameOrigin }) => sameOrigin,
      handler: new NetworkOnly(),
    },
  ],
  // Serve the precached offline page when a navigation can't be fulfilled while offline.
  // Routes are localized under /[locale]; match each non-default locale's own offline
  // page by its path prefix first, falling back to the default locale's for everything
  // else (including unprefixed/unrecognized paths).
  fallbacks: {
    entries: [
      ...routing.locales
        .filter((locale) => locale !== routing.defaultLocale)
        .map((locale) => ({
          url: `/${locale}/offline`,
          matcher: ({ request }: HandlerDidErrorCallbackParam) =>
            request.destination === "document" &&
            new URL(request.url).pathname.startsWith(`/${locale}/`) &&
            !new URL(request.url).pathname.startsWith("/api"),
        })),
      {
        url: `/${routing.defaultLocale}/offline`,
        matcher: ({ request }: HandlerDidErrorCallbackParam) =>
          request.destination === "document" && !new URL(request.url).pathname.startsWith("/api"),
      },
    ],
  },
});

serwist.addEventListeners();
