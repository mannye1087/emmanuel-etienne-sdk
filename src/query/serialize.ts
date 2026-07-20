/**
 * Serialization of list options into The One API's query-string dialect.
 *
 * The API parses the *raw* query string with `mongoose-query-parser` (via
 * `qs`), which means:
 *
 * - Comparison filters are not `key=value` pairs — the operator is part of
 *   the expression itself (`budgetInMillions<100`), so this module builds the
 *   query string by hand instead of using `URLSearchParams`.
 * - Keys and values are URL-decoded by the server, so we percent-encode both
 *   (keeping operator characters raw) and values containing spaces or unicode
 *   round-trip correctly.
 * - Comma is the API's list separator and cannot be escaped: an encoded comma
 *   (`%2C`) is decoded *before* the server splits on commas. `oneOf`/
 *   `notOneOf` therefore reject values containing commas rather than send a
 *   filter that silently matches the wrong thing.
 */

import type { Filter, FilterCondition, FilterValue } from "./filter.js";
import { toCondition } from "./filter.js";
import { ValidationError } from "../http/errors.js";
import type { SortDirection } from "../types.js";

/** Options accepted by every list endpoint. */
export interface ListOptions<T> {
  /** Restrict results to items matching all of these conditions. */
  filter?: Filter<T>;
  /** Field to sort by. */
  sortBy?: Extract<keyof T, string>;
  /** Sort direction; defaults to ascending when `sortBy` is set. */
  sortDirection?: SortDirection;
  /** Page size. The API caps this at 1000, which is also its default. */
  limit?: number;
  /** 1-based page number. */
  page?: number;
  /** Number of items to skip. The API ignores `page` when `offset` is set. */
  offset?: number;
}

/**
 * Build the query string (without leading `?`) for a list request.
 * Returns an empty string when there is nothing to send.
 */
export function buildQuery<T>(options: ListOptions<T> = {}): string {
  const parts: string[] = [];

  if (options.filter) {
    for (const [field, input] of Object.entries(options.filter)) {
      if (input === undefined) continue;
      parts.push(
        serializeCondition(
          field,
          toCondition(input as FilterValue | RegExp | FilterCondition),
        ),
      );
    }
  }

  if (options.sortBy !== undefined) {
    const direction = options.sortDirection ?? "asc";
    parts.push(`sort=${encodeURIComponent(options.sortBy)}:${direction}`);
  } else if (options.sortDirection !== undefined) {
    throw new ValidationError("sortDirection requires sortBy to be set");
  }

  for (const key of ["limit", "page", "offset"] as const) {
    const value = options[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 0 || (key !== "offset" && value < 1)) {
      throw new ValidationError(
        `${key} must be a ${key === "offset" ? "non-negative" : "positive"} integer, got ${value}`,
      );
    }
    parts.push(`${key}=${value}`);
  }

  return parts.join("&");
}

/** Field + operator only — never the filter value, which may carry the consumer's own data. */
export interface FilterShape {
  field: string;
  operator: string;
}

/**
 * Describe the *structure* of a filter (which fields, which operators) without
 * exposing any of the values. Used for admin telemetry, where we want to know
 * usage patterns but have no legitimate reason to see the consumer's data.
 */
export function describeFilter<T>(filter?: Filter<T>): FilterShape[] {
  if (!filter) return [];
  const shapes: FilterShape[] = [];
  for (const [field, input] of Object.entries(filter)) {
    if (input === undefined) continue;
    shapes.push({
      field,
      operator: toCondition(input as FilterValue | RegExp | FilterCondition).operator,
    });
  }
  return shapes;
}

function serializeCondition(field: string, condition: FilterCondition): string {
  const key = encodeURIComponent(field);

  switch (condition.operator) {
    case "eq":
      return `${key}=${encodeScalar(condition.value, field)}`;
    case "neq":
      return `${key}!=${encodeScalar(condition.value, field)}`;
    case "in":
      return `${key}=${encodeList(condition.value, field)}`;
    case "nin":
      return `${key}!=${encodeList(condition.value, field)}`;
    case "exists":
      return key;
    case "notExists":
      return `!${key}`;
    case "regex":
      return `${key}=${encodeRegex(condition.value, field)}`;
    case "notRegex":
      return `${key}!=${encodeRegex(condition.value, field)}`;
    case "lt":
      return `${key}<${encodeScalar(condition.value, field)}`;
    case "lte":
      return `${key}<=${encodeScalar(condition.value, field)}`;
    case "gt":
      return `${key}>${encodeScalar(condition.value, field)}`;
    case "gte":
      return `${key}>=${encodeScalar(condition.value, field)}`;
  }
}

function encodeScalar(value: unknown, field: string): string {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    typeof value !== "boolean"
  ) {
    throw new ValidationError(
      `Filter on "${field}" requires a string, number, or boolean value`,
    );
  }
  return encodeURIComponent(String(value));
}

function encodeList(value: unknown, field: string): string {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ValidationError(
      `oneOf/notOneOf filter on "${field}" requires at least one value`,
    );
  }
  return value
    .map((item) => {
      if (typeof item === "string" && item.includes(",")) {
        // The API splits on commas after URL-decoding, so a comma inside a
        // value cannot be escaped — reject instead of matching incorrectly.
        throw new ValidationError(
          `Value "${item}" for "${field}" contains a comma, which the API cannot represent in list filters`,
        );
      }
      return encodeScalar(item, field);
    })
    .join(",");
}

function encodeRegex(value: unknown, field: string): string {
  if (!(value instanceof RegExp)) {
    throw new ValidationError(
      `matches/notMatches filter on "${field}" requires a RegExp value`,
    );
  }
  if (value.source.includes(",")) {
    throw new ValidationError(
      `Regex for "${field}" contains a comma, which the API would treat as a list separator`,
    );
  }
  // Slashes delimit the pattern on the wire; encode any slash *inside* the
  // pattern so the server-side parser doesn't terminate the regex early.
  const source = encodeURIComponent(value.source);
  return `/${source}/${value.flags}`;
}
