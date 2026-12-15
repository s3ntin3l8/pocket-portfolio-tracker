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
let pendingReopenPath: string | null = null;
let reopenVersion = 0;
const reopenListeners = new Set<() => void>();

/** Strip a leading `/<locale>` segment so `useRouter().push` does not double-prefix it. */
function stripLocalePrefix(path: string): string {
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

/** The import the marker is waiting on, or null; reading it does not clear it. */
export function peekAssistantReturnImportId(): string | null {
  return pending?.importId ?? null;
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

/**
 * Schedule a one-shot reopen of the assistant once the router commits `returnTo` so the
 * panel's history marker is pushed onto the destination URL rather than the review URL.
 */
export function scheduleAssistantReopen(returnTo: string): void {
  pendingReopenPath = stripLocalePrefix(returnTo).split(/[?#]/)[0] || "/";
  reopenVersion += 1;
  for (const listener of reopenListeners) listener();
}

export function subscribeAssistantReopen(listener: () => void): () => void {
  reopenListeners.add(listener);
  return () => {
    reopenListeners.delete(listener);
  };
}

export function getAssistantReopenVersion(): number {
  return reopenVersion;
}

/**
 * Returns true when `pathname` matches the scheduled return target without clearing it.
 */
export function shouldAssistantReopen(pathname: string | null | undefined): boolean {
  if (!pathname || pendingReopenPath === null) return false;
  return stripLocalePrefix(pathname) === pendingReopenPath;
}

/**
 * Returns true (and clears the one-shot reopen) once `pathname` matches the scheduled
 * return target.
 */
export function consumeAssistantReopen(pathname: string | null | undefined): boolean {
  if (!shouldAssistantReopen(pathname)) return false;
  pendingReopenPath = null;
  return true;
}

export function clearAssistantReopen(): void {
  pendingReopenPath = null;
}

export function clearAssistantReturn(): void {
  pending = null;
  clearAssistantReopen();
}
