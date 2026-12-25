import { webUrl } from "../e2e/stack-env-auth.mjs";

/**
 * Compile the routes before the browser asks for them. Besides the slowness, a cold `next dev`
 * makes the sign-in fail: the first page's cookieless /api/auth/session calls each set their
 * own CSRF cookie, and one that is slow to compile can land after signIn() read the token.
 */
export default async function globalSetup() {
  for (const path of [
    "/api/auth/session",
    "/api/auth/csrf",
    "/api/auth/providers",
    "/api/local-auth-setup",
    "/api/backend/me",
    "/en",
    "/en/onboarding",
    "/en/holdings",
  ]) {
    // Any status will do (signed out, or GET on a POST route): the route is compiled.
    const res = await fetch(`${webUrl}${path}`, { signal: AbortSignal.timeout(180_000) });
    if (res.status >= 500) throw new Error(`warm-up ${path} failed: ${res.status}`);
  }
}
