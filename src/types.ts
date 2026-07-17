/**
 * Data models and shared option types.
 *
 * Field names intentionally match the API's wire format so that anything you
 * learn from the API docs transfers directly to the SDK, and vice versa.
 */

/** A movie from the LotR or Hobbit trilogies. */
export interface Movie {
  _id: string;
  name: string;
  runtimeInMinutes: number;
  budgetInMillions: number;
  boxOfficeRevenueInMillions: number;
  academyAwardNominations: number;
  academyAwardWins: number;
  rottenTomatoesScore: number;
}

/** A line of movie dialog. */
export interface Quote {
  _id: string;
  dialog: string;
  /** `_id` of the movie this quote is from. */
  movie: string;
  /** `_id` of the character who said it. */
  character: string;
  /** Duplicate of `_id`, returned by the API for historical reasons. */
  id?: string;
}

/**
 * A character from Tolkien's legendarium.
 *
 * Only `_id` and `name` are reliably present; the biographical fields are
 * sparsely populated in the dataset, so they are optional and may be absent
 * or empty strings.
 */
export interface Character {
  _id: string;
  name: string;
  race?: string;
  gender?: string;
  birth?: string;
  death?: string;
  hair?: string;
  height?: string;
  realm?: string;
  spouse?: string;
  wikiUrl?: string;
}

/** Sort direction for list requests. */
export type SortDirection = "asc" | "desc";

/**
 * One page of results plus the pagination metadata the API returns.
 *
 * The API calls the result array `docs`; the SDK renames it to `items` to
 * avoid leaking the backend's MongoDB heritage into your code.
 */
export interface Page<T> {
  items: T[];
  /** Total number of matching records across all pages. */
  total: number;
  /** Page size used for this request. */
  limit: number;
  /** Current page number (1-based). Present unless `offset` was used. */
  page?: number;
  /** Total number of pages. Present unless `offset` was used. */
  pages?: number;
  /** Offset used for this request, if any. */
  offset?: number;
}

/** Raw response envelope as returned by the API. */
export interface ApiEnvelope<T> {
  docs: T[];
  total: number;
  limit: number;
  page?: number;
  pages?: number;
  offset?: number;
}
