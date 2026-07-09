/**
 * Error hierarchy for the SDK.
 *
 * Every error thrown by the SDK extends {@link LotrError}, so callers can
 * `catch (e) { if (e instanceof LotrError) ... }` to handle SDK failures
 * without accidentally swallowing unrelated bugs. Specific subclasses let
 * callers branch on the failure mode (`instanceof RateLimitError`, etc.)
 * instead of string-matching messages or status codes.
 */

/** Base class for all errors thrown by this SDK. */
export class LotrError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The request reached the API but the API answered with an error status. */
export class ApiError extends LotrError {
  /** HTTP status code of the response. */
  readonly status: number;
  /** Parsed response body, if the API returned one. */
  readonly body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** 401 — the API key is missing, malformed, or revoked. */
export class AuthenticationError extends ApiError {}

/** 404 — the endpoint or resource does not exist. */
export class NotFoundError extends ApiError {}

/**
 * 429 — the API's rate limit (100 requests per 10 minutes) was exceeded and
 * retries were exhausted.
 */
export class RateLimitError extends ApiError {
  /** Seconds to wait before retrying, if the API provided a Retry-After header. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    message: string,
    status: number,
    body?: unknown,
    retryAfterSeconds?: number,
  ) {
    super(message, status, body);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** 5xx — the API itself failed and retries were exhausted. */
export class ServerError extends ApiError {}

/** The request never got a response: DNS failure, connection reset, etc. */
export class NetworkError extends LotrError {}

/** The request exceeded the configured `timeoutMs` and was aborted. */
export class TimeoutError extends LotrError {}

/** The SDK was used incorrectly (e.g. empty API key, invalid page number). */
export class ValidationError extends LotrError {}

/** Map an HTTP error status to the most specific ApiError subclass. */
export function apiErrorForStatus(
  status: number,
  message: string,
  body?: unknown,
  retryAfterSeconds?: number,
): ApiError {
  if (status === 401) return new AuthenticationError(message, status, body);
  if (status === 404) return new NotFoundError(message, status, body);
  if (status === 429)
    return new RateLimitError(message, status, body, retryAfterSeconds);
  if (status >= 500) return new ServerError(message, status, body);
  return new ApiError(message, status, body);
}
