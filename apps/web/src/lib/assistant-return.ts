import { routing } from "@/i18n/routing";

/**
 * In-memory return target for a draft opened for review from the assistant chat:
 * "import X was opened from path P". Cleared on page reload (the in-memory chat
 * is gone then too) and consumed once the review finishes, discards, or unmounts.
 */
interface AssistantReturnTarget {
  importId: string;
  returnTo: string;
}

const LOCALE_PREFIX = new RegExp(`^/(?:${routing.locales.join("|")})(?=[/?]|$)`);

let pending: AssistantReturnTarget | null = null;

/** Strip a leading `/<locale>` segment so `useRouter().push` does not double-prefix it. */
export function stripLocalePrefix(path: string): string {
  const stripped = path.replace(LOCALE_PREFIX, "");
  return stripped === "" || stripped.startsWith("?") ? `/${stripped}` : stripped;
}

/** Current pathname + search, ready to pass to `setAssistantReturn`. */
export function currentAssistantReturnPath(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

export function setAssistantReturn(importId: string, returnTo: string): void {
  pending = { importId, returnTo };
}

/**
 * If `importId` was opened from the assistant, clears the marker and returns the
 * locale-less return path; otherwise leaves any other import's marker untouched and
 * returns null.
 */
export function consumeAssistantReturn(importId: string): string | null {
  if (pending?.importId !== importId) return null;
  const { returnTo } = pending;
  pending = null;
  return stripLocalePrefix(returnTo);
}

export function clearAssistantReturn(): void {
  pending = null;
}
