import { Resource, type IterateOptions } from "./base.js";
import type { ListOptions } from "../query/serialize.js";
import type { Movie, Page, Quote } from "../types.js";

const PATH = "/movie";

/** Access to the movie endpoints: `/movie`, `/movie/{id}`, `/movie/{id}/quote`. */
export class MoviesResource extends Resource {
  /** Fetch one page of movies. */
  list(options?: ListOptions<Movie>): Promise<Page<Movie>> {
    return this.listPage<Movie>(PATH, "movie", options);
  }

  /**
   * Fetch a single movie by id.
   * @throws NotFoundError when no movie has that id.
   */
  get(id: string): Promise<Movie> {
    return this.getById<Movie>(PATH, "movie", id);
  }

  /**
   * Fetch one page of quotes from a specific movie.
   * Note: the API only has quote data for the LotR trilogy, so Hobbit
   * movies return empty pages.
   */
  quotes(movieId: string, options?: ListOptions<Quote>): Promise<Page<Quote>> {
    return this.listPage<Quote>(`${PATH}/${encodeURIComponent(movieId)}/quote`, "movie.quotes", options);
  }

  /** Lazily iterate all movies matching `options`, paging automatically. */
  all(options?: IterateOptions<Movie>): AsyncGenerator<Movie, void, undefined> {
    return this.iterate<Movie>(PATH, "movie", options);
  }
}
