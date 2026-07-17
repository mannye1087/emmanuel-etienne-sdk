import { describe, expect, it } from "vitest";

import { LotrClient } from "../src/client.js";
import { NotFoundError, ValidationError } from "../src/http/errors.js";
import { eq, gte } from "../src/query/filter.js";
import type { Character, Movie, Quote } from "../src/types.js";
import { envelope, mockFetch, type ScriptedReply } from "./helpers/mockFetch.js";

const FELLOWSHIP: Movie = {
  _id: "5cd95395de30eff6ebccde5c",
  name: "The Fellowship of the Ring",
  runtimeInMinutes: 178,
  budgetInMillions: 93,
  boxOfficeRevenueInMillions: 871.5,
  academyAwardNominations: 13,
  academyAwardWins: 4,
  rottenTomatoesScore: 91,
};

const QUOTE: Quote = {
  _id: "5cd96e05de30eff6ebcce7e9",
  dialog: "You shall not pass!",
  movie: "5cd95395de30eff6ebccde5c",
  character: "5cd99d4bde30eff6ebccfea0",
};

const GANDALF: Character = {
  _id: "5cd99d4bde30eff6ebccfea0",
  name: "Gandalf",
  race: "Maiar",
  gender: "Male",
  realm: "",
};

function client(...replies: ScriptedReply[]) {
  const mock = mockFetch(...replies);
  return {
    client: new LotrClient({ apiKey: "test-key", fetch: mock.fetch }),
    requests: mock.requests,
  };
}

describe("movies", () => {
  it("lists movies and translates the envelope to a Page", async () => {
    const { client: c, requests } = client({
      body: envelope([FELLOWSHIP], { total: 8, limit: 10, page: 1, pages: 1 }),
    });
    const page = await c.movies.list();

    expect(requests[0]?.url).toBe("https://the-one-api.dev/v2/movie");
    expect(page).toEqual({
      items: [FELLOWSHIP],
      total: 8,
      limit: 10,
      page: 1,
      pages: 1,
    });
  });

  it("passes filters, sorting, and pagination through to the URL", async () => {
    const { client: c, requests } = client({ body: envelope([]) });
    await c.movies.list({
      filter: { runtimeInMinutes: gte(160) },
      sortBy: "name",
      sortDirection: "desc",
      limit: 3,
      page: 2,
    });

    expect(requests[0]?.url).toBe(
      "https://the-one-api.dev/v2/movie?runtimeInMinutes>=160&sort=name:desc&limit=3&page=2",
    );
  });

  it("gets a single movie by id, unwrapping the one-element envelope", async () => {
    const { client: c, requests } = client({ body: envelope([FELLOWSHIP]) });
    const movie = await c.movies.get(FELLOWSHIP._id);

    expect(requests[0]?.url).toBe(
      `https://the-one-api.dev/v2/movie/${FELLOWSHIP._id}`,
    );
    expect(movie).toEqual(FELLOWSHIP);
  });

  it("throws NotFoundError when the id matches nothing (API returns an empty 200)", async () => {
    const { client: c } = client({ body: envelope([]) });
    await expect(c.movies.get("5cd95395de30eff6ebccde5d")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("rejects empty ids before making a request", async () => {
    const { client: c, requests } = client({ body: envelope([]) });
    await expect(c.movies.get("")).rejects.toBeInstanceOf(ValidationError);
    expect(requests).toHaveLength(0);
  });

  it("percent-encodes ids so they cannot alter the request path", async () => {
    const { client: c, requests } = client({ body: envelope([FELLOWSHIP]) });
    await c.movies.get("abc/../def");
    expect(requests[0]?.url).toBe(
      "https://the-one-api.dev/v2/movie/abc%2F..%2Fdef",
    );
  });

  it("fetches a movie's quotes with filters applied", async () => {
    const { client: c, requests } = client({ body: envelope([QUOTE]) });
    const page = await c.movies.quotes(FELLOWSHIP._id, { filter: { dialog: /pass/i } });

    expect(requests[0]?.url).toBe(
      `https://the-one-api.dev/v2/movie/${FELLOWSHIP._id}/quote?dialog=/pass/i`,
    );
    expect(page.items).toEqual([QUOTE]);
  });
});

describe("quotes", () => {
  it("lists quotes", async () => {
    const { client: c, requests } = client({ body: envelope([QUOTE]) });
    const page = await c.quotes.list({ limit: 1 });

    expect(requests[0]?.url).toBe("https://the-one-api.dev/v2/quote?limit=1");
    expect(page.items).toEqual([QUOTE]);
  });

  it("gets a single quote by id", async () => {
    const { client: c, requests } = client({ body: envelope([QUOTE]) });
    const quote = await c.quotes.get(QUOTE._id);

    expect(requests[0]?.url).toBe(
      `https://the-one-api.dev/v2/quote/${QUOTE._id}`,
    );
    expect(quote).toEqual(QUOTE);
  });
});

describe("characters", () => {
  it("lists characters with a filter and translates the envelope to a Page", async () => {
    const { client: c, requests } = client({
      body: envelope([GANDALF], { total: 1, limit: 10, page: 1, pages: 1 }),
    });
    const page = await c.characters.list({ filter: { race: eq("Maiar") } });

    expect(requests[0]?.url).toBe(
      "https://the-one-api.dev/v2/character?race=Maiar",
    );
    expect(page).toEqual({
      items: [GANDALF],
      total: 1,
      limit: 10,
      page: 1,
      pages: 1,
    });
  });

  it("gets a single character by id, unwrapping the one-element envelope", async () => {
    const { client: c, requests } = client({ body: envelope([GANDALF]) });
    const character = await c.characters.get(GANDALF._id);

    expect(requests[0]?.url).toBe(
      `https://the-one-api.dev/v2/character/${GANDALF._id}`,
    );
    expect(character).toEqual(GANDALF);
  });

  it("throws NotFoundError when the id matches nothing (API returns an empty 200)", async () => {
    const { client: c } = client({ body: envelope([]) });
    await expect(
      c.characters.get("5cd99d4bde30eff6ebccfea1"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("fetches a character's quotes with filters applied", async () => {
    const { client: c, requests } = client({ body: envelope([QUOTE]) });
    const page = await c.characters.quotes(GANDALF._id, {
      filter: { dialog: /pass/i },
    });

    expect(requests[0]?.url).toBe(
      `https://the-one-api.dev/v2/character/${GANDALF._id}/quote?dialog=/pass/i`,
    );
    expect(page.items).toEqual([QUOTE]);
  });
});

describe("auto-pagination (.all)", () => {
  it("walks every page lazily and yields all items in order", async () => {
    const pageOf = (names: string[], page: number) =>
      envelope(
        names.map((name) => ({ ...FELLOWSHIP, name })),
        { total: 5, limit: 2, page, pages: 3 },
      );
    const { client: c, requests } = client(
      { body: pageOf(["A", "B"], 1) },
      { body: pageOf(["C", "D"], 2) },
      { body: pageOf(["E"], 3) },
    );

    const names: string[] = [];
    for await (const movie of c.movies.all({ limit: 2, sortBy: "name" })) {
      names.push(movie.name);
    }

    expect(names).toEqual(["A", "B", "C", "D", "E"]);
    expect(requests.map((r) => r.url)).toEqual([
      "https://the-one-api.dev/v2/movie?sort=name:asc&limit=2&page=1",
      "https://the-one-api.dev/v2/movie?sort=name:asc&limit=2&page=2",
      "https://the-one-api.dev/v2/movie?sort=name:asc&limit=2&page=3",
    ]);
  });

  it("stops requesting once the consumer stops iterating", async () => {
    const big = envelope([FELLOWSHIP], { total: 100, limit: 1, page: 1, pages: 100 });
    const { client: c, requests } = client({ body: big });

    for await (const _ of c.movies.all({ limit: 1 })) {
      break; // consume only the first item
    }

    expect(requests).toHaveLength(1);
  });

  it("handles a single page without metadata gracefully", async () => {
    const { client: c, requests } = client({
      body: { docs: [QUOTE], total: 1, limit: 1000 },
    });

    const items = [];
    for await (const quote of c.quotes.all()) items.push(quote);

    expect(items).toEqual([QUOTE]);
    expect(requests).toHaveLength(1);
  });
});
