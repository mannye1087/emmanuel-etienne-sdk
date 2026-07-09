/**
 * Shared behavior for API resources.
 *
 * Each entity the API exposes (movies, quotes, and eventually books,
 * characters, chapters) gets a small resource class that extends this one.
 * Adding a new endpoint means declaring its paths and model type — paging,
 * filtering, and single-item unwrapping are inherited.
 */

import { NotFoundError, ValidationError } from "../http/errors.js";
import type { HttpTransport } from "../http/transport.js";
import { buildQuery, type ListOptions } from "../query/serialize.js";
import type { ApiEnvelope, Page } from "../types.js";

/** List options minus manual paging, for use with auto-paginating iteration. */
export type IterateOptions<T> = Omit<ListOptions<T>, "page" | "offset">;

export abstract class Resource {
  constructor(protected readonly transport: HttpTransport) {}

  /** Fetch one page of results. */
  protected async listPage<T>(
    path: string,
    options?: ListOptions<T>,
  ): Promise<Page<T>> {
    const envelope = await this.transport.get<ApiEnvelope<T>>(
      path,
      buildQuery(options),
    );
    return toPage(envelope);
  }

  /**
   * Fetch a single item by id.
   *
   * The API answers `GET /{resource}/{id}` with a one-element paginated
   * envelope — and with an *empty* envelope (HTTP 200) when the id is valid
   * but unknown. The SDK unwraps the envelope and converts the empty case
   * into a proper {@link NotFoundError} so callers get one consistent
   * "not found" signal.
   */
  protected async getById<T>(basePath: string, id: string): Promise<T> {
    const item = (await this.listPage<T>(`${basePath}/${validateId(id)}`))
      .items[0];
    if (item === undefined) {
      throw new NotFoundError(`No resource at ${basePath} with id "${id}"`, 404);
    }
    return item;
  }

  /**
   * Lazily yield every item matching `options`, requesting pages as needed.
   * `limit` controls the size of each underlying request, not the total.
   */
  protected async *iterate<T>(
    path: string,
    options?: IterateOptions<T>,
  ): AsyncGenerator<T, void, undefined> {
    let page = 1;
    let pages: number;
    do {
      const result = await this.listPage<T>(path, { ...options, page });
      yield* result.items;
      // Fall back to a single page if the API ever omits page metadata.
      pages = result.pages ?? 1;
      page++;
    } while (page <= pages);
  }
}

function toPage<T>(envelope: ApiEnvelope<T>): Page<T> {
  const page: Page<T> = {
    items: envelope.docs,
    total: envelope.total,
    limit: envelope.limit,
  };
  if (envelope.page !== undefined) page.page = envelope.page;
  if (envelope.pages !== undefined) page.pages = envelope.pages;
  if (envelope.offset !== undefined) page.offset = envelope.offset;
  return page;
}

function validateId(id: string): string {
  if (typeof id !== "string" || id.trim() === "") {
    throw new ValidationError("id must be a non-empty string");
  }
  return encodeURIComponent(id);
}
