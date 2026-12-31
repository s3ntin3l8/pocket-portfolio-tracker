import { vi, beforeEach } from "vitest";

// Hoisted shared state: set the auth env *before* server-api.ts is imported (its
// `authConfigured` is a module-level constant), and expose mutable session/cookie/client
// hooks the mocks below read on each call.
const h = vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.AUTHENTIK_ISSUER = "https://auth.test/o/p/";
  return {
    // The resolved access token (or null when signed out) — server-api.ts reads this via
    // the mocked accessTokenFromCookieHeader below, mirroring how it reads the real
    // session cookie server-side rather than an Auth.js `Session` object.
    accessToken: null as string | null,
    cookies: {} as Record<string, string>,
    // `never[]` params so any concretely-typed stub (e.g. `(id: string) => …`) assigns.
    client: {} as Record<string, (...args: never[]) => unknown>,
    requestHeaders: {} as Record<string, string>,
    clientConfig: undefined as { headers?: Record<string, string> } | undefined,
  };
});
export { h };

vi.mock("next/headers", () => ({
  headers: async () => new Headers(h.requestHeaders),
  cookies: async () => ({
    get: (name: string) => (h.cookies[name] !== undefined ? { value: h.cookies[name] } : undefined),
    getAll: () => Object.entries(h.cookies).map(([name, value]) => ({ name, value })),
  }),
}));

vi.mock("@/lib/session-token", () => ({
  accessTokenFromCookieHeader: async () => h.accessToken,
}));

vi.mock("@portfolio/api-client", () => {
  class ApiError extends Error {
    public readonly retryAfter: number | null;
    constructor(
      public readonly status: number,
      public readonly body: string,
      retryAfterHeader?: string | null,
    ) {
      super(`API request failed (${status})`);
      this.name = "ApiError";
      const fromHeader = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const m = /retry in (\d+)\s*seconds?/i.exec(body ?? "");
      this.retryAfter =
        status === 429
          ? Number.isFinite(fromHeader) && fromHeader > 0
            ? Math.ceil(fromHeader)
            : m
              ? Number(m[1])
              : null
          : null;
    }
  }
  return {
    ApiError,
    createApiClient: (config: { headers?: Record<string, string> }) => {
      h.clientConfig = config;
      return h.client;
    },
  };
});

export const PF = [
  { id: "p1", name: "Main", baseCurrency: "IDR" },
  { id: "p2", name: "DKB", baseCurrency: "EUR" },
];

export function doc(id: string, portfolioId: string | null) {
  return {
    id,
    category: "tax_report" as const,
    taxYear: 2025,
    source: "upload",
    originalFilename: `${id}.pdf`,
    mimeType: "application/pdf",
    sizeBytes: 1,
    portfolioId,
    portfolioLabel: null,
    storedAt: "2026-01-01T00:00:00.000Z",
  };
}

beforeEach(() => {
  h.accessToken = "tok"; // signed in by default
  h.cookies = {};
  h.requestHeaders = {};
  h.clientConfig = undefined;
  h.client = {
    // resolveSelection() now always calls listAccountHolders — default to empty list.
    listAccountHolders: async () => [],
  };
});
