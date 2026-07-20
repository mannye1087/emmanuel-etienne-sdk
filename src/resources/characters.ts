import { Resource, type IterateOptions } from "./base.js";
import type { ListOptions } from "../query/serialize.js";
import type { Character, Page, Quote } from "../types.js";

const PATH = "/character";

/** Access to the character endpoints: `/character`, `/character/{id}`, `/character/{id}/quote`. */
export class CharactersResource extends Resource {
  /** Fetch one page of characters. */
  list(options?: ListOptions<Character>): Promise<Page<Character>> {
    return this.listPage<Character>(PATH, "character", options);
  }

  /**
   * Fetch a single character by id.
   * @throws NotFoundError when no character has that id.
   */
  get(id: string): Promise<Character> {
    return this.getById<Character>(PATH, "character", id);
  }

  /**
   * Fetch one page of quotes attributed to a specific character.
   * Note: the API only has quote data for the LotR trilogy, so characters
   * who never appear in those films return empty pages.
   */
  quotes(characterId: string, options?: ListOptions<Quote>): Promise<Page<Quote>> {
    return this.listPage<Quote>(`${PATH}/${encodeURIComponent(characterId)}/quote`, "character.quotes", options);
  }

  /** Lazily iterate all characters matching `options`, paging automatically. */
  all(options?: IterateOptions<Character>): AsyncGenerator<Character, void, undefined> {
    return this.iterate<Character>(PATH, "character", options);
  }
}
