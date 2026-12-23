import { isRequestFailure } from "../parsers/request.js";
import type { Logger, ParserImage, ParseResult, ScreenshotParser } from "../parsers/types.js";

/** The HTTP status of a parser's `<code>_vision_error_<status>` error, else null. */
export function visionErrorStatus(err: unknown): number | null {
  const m = /_vision_error_(\d+)$/.exec((err as Error | undefined)?.message ?? "");
  return m ? Number(m[1]) : null;
}

/** Only a rate limit, a server error or a failed request is worth a second provider. */
function isRetryable(err: unknown): boolean {
  const status = visionErrorStatus(err);
  if (status !== null) return status === 429 || status >= 500;
  return isRequestFailure(err);
}

/**
 * A vision parser with one fallback: a retryable failure of the primary is tried once on the
 * secondary. If that fails too, the primary's error is thrown. Built per request (it records
 * who answered). Logs carry provider names and status codes, never document content.
 */
export class FallbackScreenshotParser implements ScreenshotParser {
  answeredBy?: string;

  constructor(
    private readonly primary: ScreenshotParser,
    private readonly secondary: ScreenshotParser,
  ) {}

  get name() {
    return this.primary.name;
  }

  isConfigured() {
    return this.primary.isConfigured();
  }

  async parse(image: ParserImage, log?: Logger): Promise<ParseResult> {
    try {
      const result = await this.primary.parse(image, log);
      this.answeredBy = this.primary.name;
      return result;
    } catch (err) {
      if (!isRetryable(err)) throw err;
      const fallback = this.secondary.name;
      log?.warn(
        { provider: this.primary.name, status: visionErrorStatus(err), fallback },
        "vision provider failed; trying the fallback",
      );
      try {
        const result = await this.secondary.parse(image, log);
        this.answeredBy = fallback;
        return result;
      } catch (secondaryErr) {
        log?.warn(
          { provider: fallback, status: visionErrorStatus(secondaryErr) },
          "vision fallback failed",
        );
        throw err;
      }
    }
  }
}
