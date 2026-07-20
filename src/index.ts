export { LotrClient, DEFAULT_BASE_URL } from "./client.js";
export type { LotrClientConfig } from "./client.js";

export type { Movie, Quote, Character, Page, SortDirection } from "./types.js";
export type { ListOptions } from "./query/serialize.js";
export type { FilterShape } from "./query/serialize.js";
export type { IterateOptions } from "./resources/base.js";
export type { MoviesResource } from "./resources/movies.js";
export type { QuotesResource } from "./resources/quotes.js";
export type { CharactersResource } from "./resources/characters.js";

export {
  eq,
  neq,
  oneOf,
  notOneOf,
  exists,
  notExists,
  matches,
  notMatches,
  lt,
  lte,
  gt,
  gte,
} from "./query/filter.js";
export type { Filter, FilterCondition, FilterValue } from "./query/filter.js";

export {
  LotrError,
  ApiError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  ServerError,
  NetworkError,
  TimeoutError,
  ValidationError,
} from "./http/errors.js";

export type {
  LoggingHandlers,
  SdkOperation,
  RequestEvent,
  RetryEvent,
  ResponseEvent,
  ErrorEvent,
  LoggingErrorEvent,
} from "./logging/events.js";
export type {
  TelemetryConfig,
  TelemetryCallContext,
  TelemetryPayload,
  ErrorCategory,
} from "./logging/telemetry.js";
