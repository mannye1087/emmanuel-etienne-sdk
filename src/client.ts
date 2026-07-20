import { ValidationError } from "./http/errors.js";
import { HttpTransport, type FetchLike } from "./http/transport.js";
import { CharactersResource } from "./resources/characters.js";
import { MoviesResource } from "./resources/movies.js";
import { QuotesResource } from "./resources/quotes.js";
import type { LoggingHandlers } from "./logging/events.js";
import type { TelemetryConfig } from "./logging/telemetry.js";

export interface LotrClientConfig {
  /** Access token from https://the-one-api.dev/sign-up. Required. */
  apiKey: string;
  /** Override the API root. Defaults to the public v2 API. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Defaults to 10 000. */
  timeoutMs?: number;
  /**
   * Retries after a failed attempt (rate limit, server error, network
   * failure, timeout). Defaults to 2; set to 0 to disable retrying.
   */
  maxRetries?: number;
  /** Custom fetch implementation (useful for testing or older runtimes). */
  fetch?: FetchLike;
  /**
   * Opt-in hooks for observing SDK activity — requests, retries, errors.
   * Nothing is logged anywhere unless you provide a handler.
   */
  logging?: LoggingHandlers;
  /**
   * Opt-in admin telemetry: anonymized, structural usage data (no filter
   * values, no response bodies, no API key) sent to an endpoint you
   * configure. Disabled unless `enabled: true`; `endpoint` is required when
   * enabled.
   */
  telemetry?: TelemetryConfig;
}

export const DEFAULT_BASE_URL = "https://the-one-api.dev/v2";

const DEFAULTS = {
  timeoutMs: 10_000,
  maxRetries: 2,
} as const;

/**
 * Entry point of the SDK.
 *
 * ```ts
 * const client = new LotrClient({ apiKey: process.env.LOTR_API_KEY! });
 * const movies = await client.movies.list({ filter: { academyAwardWins: gt(0) } });
 * ```
 */
export class LotrClient {
  /** `/movie` endpoints. */
  readonly movies: MoviesResource;
  /** `/quote` endpoints. */
  readonly quotes: QuotesResource;
  /** `/character` endpoints. */
  readonly characters: CharactersResource;

  constructor(config: LotrClientConfig) {
    if (!config?.apiKey || config.apiKey.trim() === "") {
      throw new ValidationError(
        "apiKey is required — get one at https://the-one-api.dev/sign-up",
      );
    }

    const fetchImpl = config.fetch ?? (globalThis.fetch as FetchLike);
    if (typeof fetchImpl !== "function") {
      throw new ValidationError(
        "No fetch implementation available: pass one via config.fetch or use Node 18+",
      );
    }

    if (config.telemetry?.enabled && !config.telemetry.endpoint) {
      throw new ValidationError(
        "telemetry.endpoint is required when telemetry.enabled is true",
      );
    }

    const transport = new HttpTransport({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl ?? DEFAULT_BASE_URL,
      timeoutMs: config.timeoutMs ?? DEFAULTS.timeoutMs,
      maxRetries: config.maxRetries ?? DEFAULTS.maxRetries,
      fetch: fetchImpl,
      logging: config.logging,
      telemetry: config.telemetry,
    });

    this.movies = new MoviesResource(transport);
    this.quotes = new QuotesResource(transport);
    this.characters = new CharactersResource(transport);
  }
}
