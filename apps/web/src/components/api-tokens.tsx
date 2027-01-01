"use client";

import type { ApiToken } from "@portfolio/api-client";
import type { DataFailure } from "@/lib/data-status";
import { ApiTokensManager } from "@/components/api-tokens-manager";
import { useApiClient } from "@/lib/api";

/** Client wrapper: binds the session-aware api-client to the token manager. */
export function ApiTokens({
  initialTokens,
  failure,
  children,
}: {
  initialTokens: ApiToken[];
  /** The server read failed: show its state instead of an empty token list. */
  failure?: DataFailure | null;
  children?: React.ReactNode;
}) {
  const api = useApiClient();
  return (
    <ApiTokensManager client={api} initialTokens={initialTokens} failure={failure}>
      {children}
    </ApiTokensManager>
  );
}
