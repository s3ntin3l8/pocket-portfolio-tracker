import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { setRequestLocale } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { ImportTasksProvider } from "@/components/import-tasks-provider";
import { SessionErrorGuard } from "@/components/session-error-guard";
import { PwaUpdater } from "@/components/pwa-updater";
import { Toaster } from "@/components/ui/sonner";
import {
  resolveSelection,
  loadMe,
  loadAccountHolders,
  loadAnomalyBadge,
  getRawScope,
} from "@/lib/server-api";
import { qualifyingHolders, scopeToCookieValue } from "@/lib/portfolio-selection";
import { getSessionState } from "@/lib/session-token";

// Auth is enforced only once it's configured, so the design-system screens stay
// viewable in local dev before Authentik is wired. Configured = AUTH_SECRET plus an
// actual login method — Authentik's issuer OR local password auth. Without the local
// arm, an AUTH_LOCAL_SECRET deployment never gated this layout and never bounced a new
// user into onboarding.
const authConfigured = Boolean(
  process.env.AUTH_SECRET && (process.env.AUTHENTIK_ISSUER || process.env.AUTH_LOCAL_SECRET),
);
// Mirrors auth.ts's own gate on registering the Authentik provider — passed to
// SessionErrorGuard so it doesn't try to sign in through a provider that isn't there.
const authentikAvailable = Boolean(process.env.AUTHENTIK_ISSUER);

// Force every route under this layout to render per-request. Without this, `next build`
// runs with no auth env / no request cookie, so `authConfigured` is false at build time,
// the `auth()` call below is skipped, and — with no dynamic API touched — Next statically
// prerenders the whole authed subtree in a signed-out snapshot (me=null, no portfolios,
// admin gate 404ing) that then gets served frozen to every real user in production. Every
// page here is per-user and reads the session cookie; none of it is safely cacheable.
export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  let serverSessionExpired = false;
  if (authConfigured) {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    const sessionState = await getSessionState(cookieHeader);
    if (!sessionState.isAuthenticated) {
      redirect(`/${locale}`);
    }
    serverSessionExpired = sessionState.isExpired;
  }

  // A failed `me` lookup just hides the Admin nav item and skips the onboarding redirect.
  const [selection, holders, me, anomalyBadge] = await Promise.all([
    resolveSelection(),
    loadAccountHolders(),
    loadMe(),
    loadAnomalyBadge(),
  ]);

  // Gate new users into onboarding until they finish it (or explicitly skip it) —
  // `onboardingCompletedAt` is set by either path (see /onboarding). Only gate when
  // `me` actually resolved (auth configured and the row exists); the migration
  // backfills every pre-existing user so this never retroactively bounces someone
  // with real portfolios back into onboarding.
  if (me && me.onboardingCompletedAt == null) {
    redirect(`/${locale}/onboarding`);
  }

  // Only surface holders with ≥2 portfolios in the switcher (a 1-portfolio holder
  // is equivalent to selecting that portfolio directly via the portfolios section).
  const qualHolders = qualifyingHolders(selection.portfolios, holders).map((h) => ({
    id: h.id,
    name: h.name,
  }));

  const serverScope = scopeToCookieValue(await getRawScope());

  return (
    <>
      <SessionErrorGuard
        serverSessionExpired={serverSessionExpired}
        authentikAvailable={authentikAvailable}
      />
      {/* mobileOffset clears the fixed bottom nav on mobile (where sonner forces
          full-width bottom placement) so a persistent toast never overlaps its tap
          targets — a real latent overlap, though not the cause of #451 (confirmed via
          user report: nav is fully visible when taps go dead, nothing overlays it).
          sonner's own mobile mode stops at 600px but the bottom bar shows up to 760px, so
          `offset` reads `--toast-offset-bottom` (globals.css), which clears the bar in that
          band too and is sonner's default 24px from 760px. */}
      <Toaster
        richColors
        position="bottom-right"
        offset={{ bottom: "var(--toast-offset-bottom)" }}
        mobileOffset={{ bottom: "calc(env(safe-area-inset-bottom) + 4.75rem)" }}
      />
      <PwaUpdater />
      <ImportTasksProvider>
        <AppShell
          portfolios={selection.portfolios.map((p) => ({
            id: p.id,
            name: p.name,
            brokerage: p.brokerage,
            accountHolder: p.accountHolder,
          }))}
          holders={qualHolders}
          selectedId={selection.selectedId}
          selectedHolderId={selection.selectedHolderId}
          serverScope={serverScope}
          isAdmin={Boolean(me?.isAdmin)}
          anomalyCount={anomalyBadge.count}
          anomalyError={anomalyBadge.hasError}
        >
          {children}
        </AppShell>
      </ImportTasksProvider>
    </>
  );
}
