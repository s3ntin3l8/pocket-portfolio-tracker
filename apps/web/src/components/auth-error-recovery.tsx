"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { AlertTriangle, Ban } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";

/**
 * Auth.js `pages.error` target. A failed OAuth callback (the classic one: a single-use
 * Authentik authorization `code` that was already consumed or whose PKCE verifier no
 * longer matches — stale/overlapping login tabs, a prefetched callback link) otherwise
 * dead-ends on Auth.js's generic 500 error page, and the only escape is clearing cookies
 * or an incognito window. Instead we bounce straight back into a *fresh* sign-in, which
 * mints new state/PKCE/nonce cookies and — since the Authentik session already exists —
 * round-trips silently to the dashboard. The stale-code trap self-heals.
 *
 * A recoverable error auto-retries exactly once per RETRY_WINDOW; if the retry lands back
 * here inside that window the code-exchange is genuinely failing (not just a stale code),
 * so we stop the redirect loop and show a manual "Try again" instead. `AccessDenied`
 * (the user declined the Authentik consent) is never auto-retried — bouncing them
 * straight back to the consent screen would be hostile.
 */
const RETRY_KEY = "auth-callback-retry-at";
const RETRY_WINDOW_MS = 30_000;

// Auth.js maps a failed authorization-code exchange (CallbackRouteError) to these codes.
// Anything not explicitly non-recoverable is treated as a stale-code case worth one retry.
const NON_RECOVERABLE = new Set(["AccessDenied", "Verification"]);

type Phase = "retrying" | "manual";

/** What the server (no sessionStorage) and the first client render show: the optimistic
 *  "retrying" view, unless the error is never auto-retried. */
function serverPhase(error: string): Phase {
  return NON_RECOVERABLE.has(error) ? "manual" : "retrying";
}

/** The real decision, in the browser: a retry inside the window means the exchange is really
 *  failing, so stop the redirect loop. */
function browserPhase(error: string): Phase {
  if (NON_RECOVERABLE.has(error)) return "manual";
  const last = Number(sessionStorage.getItem(RETRY_KEY) ?? "0");
  return Date.now() - last < RETRY_WINDOW_MS ? "manual" : "retrying";
}

const noopSubscribe = () => () => {};

export function AuthErrorRecovery({
  authentikAvailable = true,
}: {
  /** False when AUTHENTIK_ISSUER is unset — this page is Auth.js's `pages.error`
   *  target, reached only from a failed OAuth callback, so in the ordinary case
   *  Authentik is by definition configured. The exception: a stale error-page cookie
   *  from a PRIOR Authentik session outliving AUTHENTIK_ISSUER being disabled since
   *  (e.g. toggling it off for local dev — see auth.ts's own `authentikAvailable`
   *  comment). `signIn("authentik")` would then 404/land on Auth.js's bare,
   *  provider-less /api/auth/signin page — route back to the landing page instead. */
  authentikAvailable?: boolean;
}) {
  const t = useTranslations("AuthError");
  const router = useRouter();
  const error = useSearchParams().get("error") ?? "";
  // "retrying" (bounce to Authentik) vs "manual" (show a button). The server cannot read
  // sessionStorage, so the server render and the hydrating render both use `serverPhase`;
  // the browser's answer follows right after hydration (#1400: reading sessionStorage in the
  // first render made the hydrated tree differ from the server's). The browser decision is
  // made once and kept, so the auto-retry's own sessionStorage write cannot flip the view.
  // Never re-decided: `?error` does not change in place on this page (Auth.js lands here with a
  // full navigation), and the old `useState` initializer kept its first answer the same way.
  const decided = useRef<Phase | null>(null);
  const clientPhase = () => (decided.current ??= browserPhase(error));
  const phase = useSyncExternalStore(noopSubscribe, clientPhase, () => serverPhase(error));
  const startSignIn = () => {
    if (authentikAvailable) {
      void signIn("authentik", { callbackUrl: "/holdings" });
    } else {
      router.push("/");
    }
  };

  // Guard the auto-retry against React StrictMode's double-invoked effects (dev) so we
  // don't fire signIn twice.
  const started = useRef(false);

  useEffect(() => {
    // Decide from the browser's answer, not `phase`: the hydrating render still shows the
    // server's "retrying", and a retry inside the window must not fire another sign-in.
    if (started.current || clientPhase() !== "retrying") return;
    started.current = true;
    sessionStorage.setItem(RETRY_KEY, String(Date.now()));
    startSignIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (phase === "retrying") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <span className="flex size-16 items-center justify-center rounded-tile bg-muted text-muted-foreground">
          <Spinner size="xl" />
        </span>
        <h1 className="text-balance text-heading font-medium">{t("retrying")}</h1>
      </div>
    );
  }

  const denied = error === "AccessDenied";
  return (
    <ErrorState
      icon={denied ? Ban : AlertTriangle}
      tone={denied ? "neutral" : "warn"}
      title={denied ? t("deniedTitle") : t("title")}
      body={denied ? t("deniedBody") : t("body")}
      primary={
        <Button
          onClick={() => {
            sessionStorage.removeItem(RETRY_KEY);
            startSignIn();
          }}
        >
          {t("retry")}
        </Button>
      }
    />
  );
}
