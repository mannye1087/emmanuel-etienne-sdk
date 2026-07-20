/**
 * The single place where HTTP happens.
 *
 * Resources never touch `fetch` directly — they describe *what* to request
 * (path + query) and the transport handles *how*: authentication, timeouts,
 * retries with exponential backoff, and mapping failures onto the SDK's error
 * hierarchy. This keeps cross-cutting behavior consistent across every
 * endpoint, present and future.
 *
 * It's also the only place that emits observability events and admin
 * telemetry — both are per-HTTP-attempt concerns (retries, timing, status),
 * so they belong next to the retry loop rather than in the resource layer.
 */

import {
  apiErrorForStatus,
  NetworkError,
  TimeoutError,
} from "./errors.js";
import { safeEmit, type LoggingHandlers, type SdkOperation } from "../logging/events.js";
import {
  buildTelemetryPayload,
  errorCategoryFor,
  generateInstallId,
  sendTelemetry,
  type TelemetryCallContext,
  type TelemetryConfig,
  type TelemetryPayload,
} from "../logging/telemetry.js";

/** Minimal fetch signature; lets callers inject a custom or mock implementation. */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    signal: AbortSignal;
    body?: string;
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
  /** Opt-in hooks for observing SDK activity. */
  logging?: LoggingHandlers | undefined;
  /** Opt-in admin telemetry. */
  telemetry?: TelemetryConfig | undefined;
}

const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 8_000;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export class HttpTransport {
  private readonly config: TransportConfig;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly installId: string;

  constructor(config: TransportConfig) {
    this.config = config;
    this.sleep = config.sleep ?? defaultSleep;
    this.installId = generateInstallId();
  }

  /**
   * GET `path` (with optional pre-serialized query string) and return the
   * parsed JSON body. Retries 429s, 5xxs, network failures, and timeouts up
   * to `maxRetries` times with exponential backoff, honoring Retry-After.
   *
   * `callContext` is purely descriptive metadata from the resource layer
   * (which resource/operation/filters this call represents) used only for
   * observability events and telemetry — it has no effect on the request.
   */
  async get<T>(
    path: string,
    query?: string,
    callContext?: TelemetryCallContext,
  ): Promise<T> {
    const url =
      this.config.baseUrl.replace(/\/$/, "") +
      path +
      (query ? `?${query}` : "");
    const resource = callContext?.resource ?? "unknown";
    const operation = callContext?.operation ?? "list";
    const startedAt = Date.now();

    let lastError!: Error;
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) {
        const delayMs = backoffMs(attempt, lastError);
        safeEmit(this.config.logging, "onRetry", this.config.logging?.onRetry, {
          resource,
          operation,
          attempt: attempt + 1,
          delayMs,
          reason: lastError.message,
        });
        await this.sleep(delayMs);
      }

      safeEmit(this.config.logging, "onRequest", this.config.logging?.onRequest, {
        resource,
        operation,
        url,
        attempt: attempt + 1,
      });

      try {
        const { body, status } = await this.attempt<T>(url);
        const latencyMs = Date.now() - startedAt;
        safeEmit(this.config.logging, "onResponse", this.config.logging?.onResponse, {
          resource,
          operation,
          url,
          status,
          attempt: attempt + 1,
          latencyMs,
        });
        this.emitTelemetry(callContext, {
          status: "success",
          httpStatus: status,
          errorCategory: null,
          retryCount: attempt,
          latencyMs,
        });
        return body;
      } catch (error) {
        lastError = error as Error;
        if (!isRetryable(lastError)) {
          this.failCall(resource, operation, url, lastError, attempt, startedAt, callContext);
          throw lastError;
        }
      }
    }
    this.failCall(resource, operation, url, lastError, this.config.maxRetries, startedAt, callContext);
    throw lastError;
  }

  private failCall(
    resource: string,
    operation: SdkOperation,
    url: string,
    error: Error,
    attempt: number,
    startedAt: number,
    callContext: TelemetryCallContext | undefined,
  ): void {
    const latencyMs = Date.now() - startedAt;
    safeEmit(this.config.logging, "onError", this.config.logging?.onError, {
      resource,
      operation,
      url,
      error,
      attempt: attempt + 1,
      latencyMs,
    });
    this.emitTelemetry(callContext, {
      status: "error",
      httpStatus: (error as { status?: number }).status ?? null,
      errorCategory: errorCategoryFor(error),
      retryCount: attempt,
      latencyMs,
    });
  }

  private emitTelemetry(
    callContext: TelemetryCallContext | undefined,
    outcome: TelemetryPayload["outcome"],
  ): void {
    const telemetry = this.config.telemetry;
    if (!telemetry?.enabled) return;
    const payload = buildTelemetryPayload(this.installId, callContext, outcome);
    // Fire-and-forget: never awaited, never allowed to affect the real call.
    void sendTelemetry(telemetry, payload, this.config.fetch, this.config.logging);
  }

  private async attempt<T>(url: string): Promise<{ body: T; status: number }> {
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

    return { body: body as T, status: response.status };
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
