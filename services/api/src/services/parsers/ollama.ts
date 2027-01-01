import type { AppConfig } from "../../plugins/env.js";
import type { Logger, ParserImage, ParseResult, ScreenshotParser } from "./types.js";
import { visionFetch } from "./request.js";
import { openAiImagePart } from "../ai/media-blocks.js";
import {
  JSON_EXTRACTION_PROMPT,
  VISION_TIMEOUT_MS,
  parseJsonObject,
  validateContracts,
  validateDrafts,
} from "./shared.js";

let defaultModel = "";

/** Set the model used when a parser is built without one. */
export function configureOllama(config: Pick<AppConfig, "OLLAMA_VISION_MODEL">): void {
  defaultModel = config.OLLAMA_VISION_MODEL;
}

export interface OllamaParserOptions {
  /** Base URL of the Ollama (or LM Studio) instance. Empty string = not configured. */
  baseUrl?: string;
  /** Vision model to use (e.g. qwen2.5vl:7b). Falls back to the OLLAMA_VISION_MODEL setting. */
  model?: string;
  /** Sent as `Authorization: Bearer` when set (an authenticated OpenAI-compatible server). */
  apiKey?: string;
  /** Provider name for logs and error codes (default "ollama"; `openai-compatible` reuses this). */
  name?: string;
  /** Override fetch for tests. */
  fetch?: typeof fetch;
}

/**
 * Ollama / LM Studio vision parser (also the `openai-compatible` provider, via `name` + `apiKey`) (OpenAI-compatible chat completions at /v1/chat/completions).
 * Requires a local multimodal model (e.g. qwen2.5vl:7b) to be running at the base URL.
 *
 * Configured via the `OLLAMA_BASE_URL` env var or an admin-managed DB url-override on the
 * "ollama" vision provider entry. When neither is set, `isConfigured()` returns false and
 * this parser is skipped in the fallback chain — the localhost default is NOT assumed to be
 * running. No API key is needed for local endpoints.
 *
 * **PDF limitation**: local multimodal models typically ingest images only. Passing a PDF
 * buffer will throw `ollama_pdf_not_supported`; the caller should pre-render PDF pages to
 * images before routing to this parser.
 */
export class OllamaVisionParser implements ScreenshotParser {
  readonly name: string;
  private readonly code: string;
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly doFetch: typeof fetch;

  constructor(opts: OllamaParserOptions = {}) {
    this.name = opts.name ?? "ollama";
    this.code = this.name.replace(/\W+/g, "_");
    this.apiKey = opts.apiKey || undefined;
    this.baseUrl = opts.baseUrl ?? "";
    this.model = opts.model ?? (defaultModel || "qwen2.5vl:7b");
    this.doFetch = opts.fetch ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return this.baseUrl.trim().length > 0;
  }

  async parse(image: ParserImage, log?: Logger): Promise<ParseResult> {
    if (!this.isConfigured()) {
      throw new Error(`${this.code}_parser_not_configured`);
    }
    if (image.mimeType === "application/pdf") {
      throw new Error(`${this.code}_pdf_not_supported`);
    }

    log?.debug(
      {
        provider: this.name,
        model: this.model,
        mimeType: image.mimeType,
        bytes: image.data.length,
      },
      "vision request",
    );
    const t0 = Date.now();

    const imagePart = openAiImagePart(image.mimeType, image.data.toString("base64"));
    const res = await visionFetch(this.doFetch, `${this.baseUrl}/v1/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          {
            role: "user",
            content: [imagePart, { type: "text", text: JSON_EXTRACTION_PROMPT }],
          },
        ],
      }),
    });

    if (!res.ok) {
      log?.error(
        { provider: this.name, status: res.status, statusText: res.statusText },
        "vision http error",
      );
      throw new Error(`${this.code}_vision_error_${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    const obj = parseJsonObject(text) as {
      transactions?: unknown;
      goldContracts?: unknown;
      accountNumber?: unknown;
    };
    const parseErrors: { line: number; message: string }[] = [];
    const result = {
      drafts: validateDrafts(obj.transactions, parseErrors),
      contracts: validateContracts(obj.goldContracts),
      accountNumber: typeof obj.accountNumber === "string" ? obj.accountNumber : null,
      errors: parseErrors,
    };
    log?.info(
      {
        provider: this.name,
        drafts: result.drafts.length,
        contracts: result.contracts.length,
        latencyMs: Date.now() - t0,
      },
      "vision parse complete",
    );
    return result;
  }
}
