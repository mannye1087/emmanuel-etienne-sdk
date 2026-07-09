/**
 * Live smoke tests against the real API.
 *
 * These are opt-in so the main suite stays fast, deterministic, and runnable
 * offline (and doesn't eat into the API's 100-requests-per-10-minutes limit):
 *
 *   LOTR_API_KEY=your-key npm run test:integration
 */

import { beforeAll, describe, expect, it } from "vitest";

import { gte, matches } from "../src/query/filter.js";
import { LotrClient, NotFoundError, ServerError } from "../src/index.js";

const apiKey = process.env.LOTR_API_KEY;
const enabled = process.env.RUN_INTEGRATION === "1" && !!apiKey;

describe.runIf(enabled)("live API", () => {
  let client: LotrClient;
  beforeAll(() => {
    client = new LotrClient({ apiKey: apiKey! });
  });

  it("lists all eight movies", async () => {
    const page = await client.movies.list();
    expect(page.total).toBe(8);
    expect(page.items.map((m) => m.name)).toContain("The Two Towers");
  });

  it("filters server-side with comparison operators", async () => {
    const page = await client.movies.list({
      filter: { runtimeInMinutes: gte(160) },
    });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((m) => m.runtimeInMinutes >= 160)).toBe(true);
  });

  it("sorts server-side — or hits the known upstream sort bug", async () => {
    // As of July 2026 the API returns HTTP 500 for any `sort` on /movie and
    // /quote (verified with the documentation's own examples; /book and
    // /character sort fine). The SDK sends the documented format, so this
    // test accepts either a sorted result (bug fixed upstream) or the
    // current ServerError. See "Known upstream API issues" in the README.
    const result = await client.movies
      .list({ sortBy: "name" })
      .then((page) => page.items.map((m) => m.name))
      .catch((error: unknown) => error);

    if (Array.isArray(result)) {
      expect(result).toEqual([...result].sort());
    } else {
      expect(result).toBeInstanceOf(ServerError);
    }
  });

  it("supports regex filters with spaces and slashes handled by the SDK", async () => {
    const page = await client.movies.list({ filter: { name: matches(/of the/i) } });
    expect(page.items.length).toBeGreaterThan(0);
    for (const movie of page.items) {
      expect(movie.name.toLowerCase()).toContain("of the");
    }
  });

  it("fetches a movie, its quotes, and a single quote", async () => {
    const [towers] = (
      await client.movies.list({ filter: { name: "The Two Towers" } })
    ).items;
    expect(towers).toBeDefined();

    const movie = await client.movies.get(towers!._id);
    expect(movie.name).toBe("The Two Towers");

    const quotes = await client.movies.quotes(movie._id, { limit: 5 });
    expect(quotes.items.length).toBeGreaterThan(0);
    expect(quotes.items[0]!.movie).toBe(movie._id);

    const quote = await client.quotes.get(quotes.items[0]!._id);
    expect(quote.dialog).toBe(quotes.items[0]!.dialog);
  });

  it("translates the API's empty-envelope response into NotFoundError", async () => {
    await expect(
      client.movies.get("5cd95395de30eff6ebccde00"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("paginates automatically", async () => {
    const names: string[] = [];
    for await (const movie of client.movies.all({ limit: 3 })) {
      names.push(movie.name);
    }
    expect(names).toHaveLength(8);
    expect(new Set(names).size).toBe(8);
  });
});

describe.runIf(!enabled)("live API (skipped)", () => {
  it.skip("set RUN_INTEGRATION=1 and LOTR_API_KEY to run live tests", () => {});
});
