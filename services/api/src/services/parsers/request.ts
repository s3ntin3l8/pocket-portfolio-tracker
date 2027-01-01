import { isAbortError } from "../../lib/abort-error.js";

const failedRequests = new WeakSet<object>();

/**
 * Run a parser's HTTP request, remembering an error thrown by the request itself (network
 * failure, abort, timeout). The same error type from reading the response is not marked.
 */
export async function visionFetch(
  doFetch: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await doFetch(url, init);
  } catch (err) {
    if (err instanceof TypeError || isAbortError(err)) {
      failedRequests.add(err as object);
    }
    throw err;
  }
}

export const isRequestFailure = (err: unknown): boolean =>
  typeof err === "object" && err !== null && failedRequests.has(err);
