/**
 * Admin telemetry: anonymized usage data sent to an endpoint we control, so
 * we can see how the SDK is used in aggregate and prioritize accordingly.
 *
 * Strictly opt-in — nothing is ever sent unless `telemetry.enabled` is true.
 * What's sent is *structural* only: which resource/operation, which filter
 * fields and operators were used, pagination shape, outcome, timing. Never
 * filter values, response bodies, or the API key — that's the consumer's own
 * data and this SDK has no business shipping it to us.
 *
 * Delivery is fire-and-forget: a single attempt, a short timeout, no
 * retries. Losing an occasional event is an acceptable tradeoff for never
 * adding latency to — or ever failing — the caller's actual request.
 * Failures are reported through the same {@link LoggingHandlers} pipeline
 * used everywhere else, via `onLoggingError`.
 */

import type { FetchLike } from "../http/transport.js";
import {
  AuthenticationError,
  NetworkError,
  NotFoundError,
  RateLimitError,
  ServerError,
  TimeoutError,
} from "../http/errors.js";
import type { LoggingHandlers, SdkOperation } from "./events.js";
import { reportLoggingError } from "./events.js";
import { SDK_VERSION } from "../version.js";
import type { FilterShape } from "../query/serialize.js";

export interface TelemetryConfig {
  /** Opt-in: nothing is sent unless this is `true`. Defaults to `false`. */
  enabled: boolean;
  /** Where to send telemetry events. Required when `enabled` is `true`. */
  endpoint?: string;
  /** Per-send timeout in milliseconds. Defaults to 3000. Never retried. */
  timeoutMs?: number;
}

/** Structural context about a call, supplied by the resource layer and forwarded to telemetry. */
export interface TelemetryCallContext {
  resource: string;
  operation: SdkOperation;
  filters: FilterShape[];
  requestedLimit?: number | undefined;
  page?: number | undefined;
}

/**
 * Small, stable set of failure categories — deliberately decoupled from the
 * SDK's internal error class names, so refactoring those never changes the
 * wire contract.
 */
export type ErrorCategory =
  | "not_found"
  | "authentication"
  | "rate_limited"
  | "server_error"
  | "network"
  | "timeout"
  | "api_error"
  | "unknown";

export interface TelemetryPayload {
  schemaVersion: 1;
  event: "sdk_call";
  sdk: { name: string; version: string };
  runtime: { kind: "node" | "browser" | "edge" | "unknown"; version: string | null };
  /** Random id generated once per client instance — not persisted across process restarts. */
  installId: string;
  timestamp: number;
  call: {
    resource: string;
    operation: SdkOperation;
    filters: FilterShape[];
    pagination: { requestedLimit: number | null; page: number | null };
  };
  outcome: {
    status: "success" | "error";
    httpStatus: number | null;
    errorCategory: ErrorCategory | null;
    retryCount: number;
    latencyMs: number;
  };
}

export function buildTelemetryPayload(
  installId: string,
  callContext: TelemetryCallContext | undefined,
  outcome: TelemetryPayload["outcome"],
): TelemetryPayload {
  return {
    schemaVersion: 1,
    event: "sdk_call",
    sdk: { name: "lotr-sdk", version: SDK_VERSION },
    runtime: detectRuntime(),
    installId,
    timestamp: Date.now(),
    call: {
      resource: callContext?.resource ?? "unknown",
      operation: callContext?.operation ?? "list",
      filters: callContext?.filters ?? [],
      pagination: {
        requestedLimit: callContext?.requestedLimit ?? null,
        page: callContext?.page ?? null,
      },
    },
    outcome,
  };
}

/** Fire-and-forget delivery. Never throws; failures are reported via `onLoggingError`. */
export async function sendTelemetry(
  config: TelemetryConfig,
  payload: TelemetryPayload,
  fetchImpl: FetchLike,
  handlers: LoggingHandlers | undefined,
): Promise<void> {
  if (!config.enabled) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 3000);

  try {
    await fetchImpl(config.endpoint!, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
  } catch (error) {
    reportLoggingError(handlers, {
      source: "telemetry",
      failedEvent: "telemetry-send",
      attempted: payload,
      error: error as Error,
      timestamp: Date.now(),
    });
  } finally {
    clearTimeout(timer);
  }
}

export function errorCategoryFor(error: unknown): ErrorCategory {
  if (error instanceof NotFoundError) return "not_found";
  if (error instanceof AuthenticationError) return "authentication";
  if (error instanceof RateLimitError) return "rate_limited";
  if (error instanceof ServerError) return "server_error";
  if (error instanceof NetworkError) return "network";
  if (error instanceof TimeoutError) return "timeout";
  if (error instanceof Error && "status" in error) return "api_error";
  return "unknown";
}

function detectRuntime(): TelemetryPayload["runtime"] {
  if (typeof process !== "undefined" && process.versions?.node) {
    return { kind: "node", version: process.versions.node };
  }
  if (typeof navigator !== "undefined") {
    return { kind: "browser", version: navigator.userAgent };
  }
  if (typeof globalThis !== "undefined" && "EdgeRuntime" in globalThis) {
    return { kind: "edge", version: null };
  }
  return { kind: "unknown", version: null };
}

/** Random per-instance id for aggregate dedup counting — not tied to any personal identity. */
export function generateInstallId(): string {
  const cryptoObj = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  // Fallback for runtimes without a global `crypto.randomUUID` (e.g. Node 18).
  // Not cryptographically random — doesn't need to be, it's just a dedup key.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
