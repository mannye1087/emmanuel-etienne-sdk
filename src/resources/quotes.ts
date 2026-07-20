import { Resource, type IterateOptions } from "./base.js";
import type { ListOptions } from "../query/serialize.js";
import type { Page, Quote } from "../types.js";

const PATH = "/quote";

/** Access to the quote endpoints: `/quote`, `/quote/{id}`. */
export class QuotesResource extends Resource {
  /** Fetch one page of quotes. */
  list(options?: ListOptions<Quote>): Promise<Page<Quote>> {
    return this.listPage<Quote>(PATH, "quote", options);
  }

  /**
   * Fetch a single quote by id.
   * @throws NotFoundError when no quote has that id.
   */
  get(id: string): Promise<Quote> {
    return this.getById<Quote>(PATH, "quote", id);
  }

  /** Lazily iterate all quotes matching `options`, paging automatically. */
  all(options?: IterateOptions<Quote>): AsyncGenerator<Quote, void, undefined> {
    return this.iterate<Quote>(PATH, "quote", options);
  }
}
