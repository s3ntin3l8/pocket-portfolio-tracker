import type { TrConnection } from "@portfolio/api-client";

/**
 * Whether a Trade Republic connection needs the user to renew it: the login expired, the last
 * sync failed, or a renew was abandoned mid-pairing (`awaiting_2fa` with no pairing behind it,
 * which the server reaps to `expired` within the hour; until then it counts as expired so the
 * prompt never disappears). A first setup (no sync and no error left behind) is not a renew.
 * Returns the connection as the renew flow should see it, or null when nothing is needed.
 */
export function trRenewState(connection: TrConnection | null): TrConnection | null {
  if (!connection || !connection.portfolioId) return null;
  const abandoned =
    connection.status === "awaiting_2fa" &&
    connection.pairingMethod === null &&
    (connection.lastSyncAt !== null || connection.lastError !== null);
  if (connection.status !== "expired" && connection.status !== "error" && !abandoned) return null;
  return abandoned ? { ...connection, status: "expired" } : connection;
}
