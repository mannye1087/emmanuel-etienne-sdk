/**
 * The single place where HTTP happens.
 *
 * Resources never touch `fetch` directly — they describe *what* to request
 * (path + query) and the transport handles *how*: authentication, timeouts,
 * retries with exponential backoff, and mapping failures onto the SDK's error
 * hierarchy. This keeps cross-cutting behavior consistent across every
 * endpoint, present and future.
 */

import {
  apiErrorForStatus,
  NetworkError,
  TimeoutError,
} from "./errors.js";

/** Minimal fetch signature; lets callers inject a custom or mock implementation. */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    signal: AbortSignal;
  },
) => Promise<Response>;

export interface TransportConfig {
  apiKey: string;
  baseUrl: string;
  /** Per-attempt timeout in milliseconds. */
  timeoutMs: number;
  /** Retries after the first attempt (0 disables retrying). */
  maxRetries: number;
  fetch: FetchLike;
  /** Injectable delay, so tests can run retry schedules instantly. */
  sleep?: (ms: number) => Promise<void>;
}

const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 8_000;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export class HttpTransport {
  private readonly config: TransportConfig;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(config: TransportConfig) {
    this.config = config;
    this.sleep = config.sleep ?? defaultSleep;
  }

  /**
   * GET `path` (with optional pre-serialized query string) and return the
   * parsed JSON body. Retries 429s, 5xxs, network failures, and timeouts up
   * to `maxRetries` times with exponential backoff, honoring Retry-After.
   */
  async get<T>(path: string, query?: string): Promise<T> {
    const url =
      this.config.baseUrl.replace(/\/$/, "") +
      path +
      (query ? `?${query}` : "");

    let lastError: Error;
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) {
        await this.sleep(backoffMs(attempt, lastError!));
      }
      try {
        return await this.attempt<T>(url);
      } catch (error) {
        lastError = error as Error;
        if (!isRetryable(lastError)) throw lastError;
      }
    }
    throw lastError!;
  }

  private async attempt<T>(url: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

    let response: Response;
    try {
      response = await this.config.fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new TimeoutError(
          `Request to ${url} timed out after ${this.config.timeoutMs}ms`,
        );
      }
      throw new NetworkError(`Request to ${url} failed: ${String(error)}`, {
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }

    const body = await parseBody(response);

    if (!response.ok) {
      throw apiErrorForStatus(
        response.status,
        apiMessage(body) ??
          `Request to ${url} failed with status ${response.status}`,
        body,
        retryAfterSeconds(response),
      );
    }

    return body as T;
  }
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** The API reports errors as `{ success: false, message: "..." }`. */
function apiMessage(body: unknown): string | undefined {
  if (
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
  ) {
    return body.message;
  }
  return undefined;
}

function retryAfterSeconds(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (header === null) return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function isRetryable(error: Error): boolean {
  if (error instanceof NetworkError || error instanceof TimeoutError) {
    return true;
  }
  const status = (error as { status?: number }).status;
  return status === 429 || (status !== undefined && status >= 500);
}

/** Exponential backoff with full jitter; honors Retry-After for rate limits. */
function backoffMs(attempt: number, lastError: Error): number {
  const retryAfter = (lastError as { retryAfterSeconds?: number })
    .retryAfterSeconds;
  if (retryAfter !== undefined) return retryAfter * 1000;
  const ceiling = Math.min(
    BASE_BACKOFF_MS * 2 ** (attempt - 1),
    MAX_BACKOFF_MS,
  );
  return Math.random() * ceiling;
}
