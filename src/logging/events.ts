/**
 * Consumer-facing observability hooks.
 *
 * These fire once per actual HTTP attempt (not once per logical SDK call),
 * so they're the right place to debug retries, timeouts, and rate limiting
 * from inside the consumer's own app. A handler is never allowed to affect
 * the request it's observing: every invocation goes through {@link safeEmit},
 * which catches, reports the failure, and moves on.
 */

export type SdkOperation = "list" | "get" | "all";

export interface RequestEvent {
  resource: string;
  operation: SdkOperation;
  url: string;
  /** 1-based attempt number for this logical request. */
  attempt: number;
}

export interface RetryEvent {
  resource: string;
  operation: SdkOperation;
  /** 1-based number of the attempt about to be made. */
  attempt: number;
  delayMs: number;
  /** Message of the error that triggered this retry. */
  reason: string;
}

export interface ResponseEvent {
  resource: string;
  operation: SdkOperation;
  url: string;
  status: number;
  attempt: number;
  latencyMs: number;
}

export interface ErrorEvent {
  resource: string;
  operation: SdkOperation;
  url: string;
  error: Error;
  attempt: number;
  latencyMs: number;
}

/** Reported when delivering an event — to a consumer handler or to telemetry — fails. */
export interface LoggingErrorEvent {
  source: "consumer-handler" | "telemetry";
  /** Which handler/sink failed, e.g. `"onRequest"` or `"telemetry-send"`. */
  failedEvent: string;
  /** The event or payload that was being delivered when the failure happened. */
  attempted: unknown;
  error: Error;
  timestamp: number;
}

/** Opt-in hooks for observing SDK activity. All are optional; none are called unless provided. */
export interface LoggingHandlers {
  onRequest?: (event: RequestEvent) => void;
  onRetry?: (event: RetryEvent) => void;
  onResponse?: (event: ResponseEvent) => void;
  onError?: (event: ErrorEvent) => void;
  /**
   * Called when delivering any of the above — or a telemetry payload — throws.
   * Never called recursively: a throw here falls back to a single
   * `console.error` rather than looping, so a broken handler can never crash
   * a real request.
   */
  onLoggingError?: (event: LoggingErrorEvent) => void;
}

/**
 * Invoke `handler` with `event`, guaranteeing it never throws back into the
 * caller. On failure, reports through `handlers.onLoggingError` (see
 * {@link reportLoggingError} for what happens if that's missing or also throws).
 */
export function safeEmit<E>(
  handlers: LoggingHandlers | undefined,
  key: Exclude<keyof LoggingHandlers, "onLoggingError">,
  handler: ((event: E) => void) | undefined,
  event: E,
): void {
  if (!handler) return;
  try {
    handler(event);
  } catch (error) {
    reportLoggingError(handlers, {
      source: "consumer-handler",
      failedEvent: key,
      attempted: event,
      error: error as Error,
      timestamp: Date.now(),
    });
  }
}

/**
 * Report a logging/telemetry failure. If `onLoggingError` is missing, or
 * throws itself, falls back to a single `console.error` — a failure is never
 * completely invisible, even with no hooks configured.
 */
export function reportLoggingError(
  handlers: LoggingHandlers | undefined,
  event: LoggingErrorEvent,
): void {
  const onLoggingError = handlers?.onLoggingError;
  if (!onLoggingError) {
    console.error("lotr-sdk: logging failure (no onLoggingError handler configured):", event);
    return;
  }
  try {
    onLoggingError(event);
  } catch (error) {
    console.error("lotr-sdk: onLoggingError handler itself threw:", error, "— original failure:", event);
  }
}
