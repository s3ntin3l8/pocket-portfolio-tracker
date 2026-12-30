"use client";

import { DeleteAccountPanel } from "@/components/delete-account-panel";
import { useApiClient } from "@/lib/api";

/** Client wrapper: binds the session-aware api-client to the delete-account panel. */
export function DeleteAccount({ email, local }: { email: string; local: boolean }) {
  const api = useApiClient();
  return <DeleteAccountPanel client={api} email={email} local={local} />;
}
