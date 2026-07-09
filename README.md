# lotr-sdk

A TypeScript SDK for [The One API](https://the-one-api.dev) — typed, promise-based access to *The Lord of the Rings* movie and quote data, with first-class filtering, sorting, pagination, retries, and error handling.

Works in Node 18+ and any runtime with `fetch`. Zero runtime dependencies.

## Installation

```bash
npm install          # from a checkout of this repo
npm run build        # emits dist/ (ESM + CJS + type declarations)
```

> This SDK is intentionally **not published to npm** (per the exercise instructions — `"private": true` guards against accidental publishing). To consume it from another local project: `npm install /path/to/this/repo`.

## Quickstart

```ts
import { LotrClient, gt } from "lotr-sdk";

const client = new LotrClient({ apiKey: process.env.LOTR_API_KEY! });

const movies = await client.movies.list({ filter: { academyAwardWins: gt(0) } });
for (const movie of movies.items) {
  console.log(`${movie.name} — ${movie.academyAwardWins} Oscars`);
}
```

Get a free API key at [the-one-api.dev/sign-up](https://the-one-api.dev/sign-up).

## API

### Client

```ts
const client = new LotrClient({
  apiKey: "...",            // required
  baseUrl: "...",           // optional, defaults to https://the-one-api.dev/v2
  timeoutMs: 10_000,        // optional, per-request timeout
  maxRetries: 2,            // optional, retries for 429 / 5xx / network errors
  fetch: customFetch,       // optional, inject your own fetch
});
```

### Movies

| Method | Returns | API endpoint |
| --- | --- | --- |
| `client.movies.list(options?)` | `Page<Movie>` | `GET /movie` |
| `client.movies.get(id)` | `Movie` | `GET /movie/{id}` |
| `client.movies.quotes(movieId, options?)` | `Page<Quote>` | `GET /movie/{id}/quote` |
| `client.movies.all(options?)` | `AsyncGenerator<Movie>` | `GET /movie` (auto-paged) |

### Quotes

| Method | Returns | API endpoint |
| --- | --- | --- |
| `client.quotes.list(options?)` | `Page<Quote>` | `GET /quote` |
| `client.quotes.get(id)` | `Quote` | `GET /quote/{id}` |
| `client.quotes.all(options?)` | `AsyncGenerator<Quote>` | `GET /quote` (auto-paged) |

### Filtering

Filters are typed against the model's fields — a typo in a field name is a compile error. Build conditions with the exported helpers:

```ts
import { eq, neq, oneOf, notOneOf, exists, notExists, matches, notMatches, lt, lte, gt, gte } from "lotr-sdk";

await client.movies.list({
  filter: {
    name: matches(/king/i),        // regex match       → ?name=/king/i
    runtimeInMinutes: gte(160),    // comparison        → ?runtimeInMinutes>=160
    academyAwardWins: gt(0),       //                   → ?academyAwardWins>0
  },
});

await client.quotes.list({
  filter: {
    dialog: /precious/i,           // bare RegExp is shorthand for matches()
    character: "5cd99d4bde30eff6ebccfea0",  // bare value is shorthand for eq()
  },
});
```

| Helper | Meaning | Wire format |
| --- | --- | --- |
| `eq(v)` / bare value | equals | `field=v` |
| `neq(v)` | not equals | `field!=v` |
| `oneOf(a, b)` | any of | `field=a,b` |
| `notOneOf(a, b)` | none of | `field!=a,b` |
| `exists()` | field present | `field` |
| `notExists()` | field absent | `!field` |
| `matches(/re/i)` / bare RegExp | regex match | `field=/re/i` |
| `notMatches(/re/i)` | regex non-match | `field!=/re/i` |
| `lt(n)` `lte(n)` `gt(n)` `gte(n)` | comparisons | `field<n` `field<=n` `field>n` `field>=n` |

Values are percent-encoded automatically (spaces, unicode, slashes inside regexes). One API limitation to know about: commas inside `oneOf`/`notOneOf` values can't be escaped in the API's query dialect, so the SDK rejects them with a `ValidationError` rather than sending a filter that matches the wrong thing.

### Sorting and pagination

```ts
const page = await client.movies.list({
  sortBy: "runtimeInMinutes",   // typed: must be a Movie field
  sortDirection: "desc",        // "asc" (default) | "desc"
  limit: 5,                     // page size
  page: 2,                      // 1-based; or use `offset` instead
});

page.items;   // Movie[]
page.total;   // total matches across all pages
page.page;    // current page
page.pages;   // total pages
```

> **Heads-up:** the live API currently returns HTTP 500 for *any* `sort` on `/movie` and `/quote` — see [Known upstream API issues](#known-upstream-api-issues).

To consume every matching item without managing pages yourself, use the async iterator — it fetches pages lazily and stops requesting as soon as you stop consuming:

```ts
for await (const quote of client.quotes.all({ filter: { dialog: /precious/i }, limit: 100 })) {
  console.log(quote.dialog);
  if (enough) break;   // no further pages are fetched
}
```

### Error handling

All SDK errors extend `LotrError`, so one `instanceof` check covers everything. Specific subclasses let you branch on the failure mode:

```ts
import { AuthenticationError, NotFoundError, RateLimitError } from "lotr-sdk";

try {
  const movie = await client.movies.get(id);
} catch (error) {
  if (error instanceof NotFoundError) { /* no movie with that id */ }
  else if (error instanceof RateLimitError) { /* error.retryAfterSeconds */ }
  else if (error instanceof AuthenticationError) { /* bad API key */ }
  else throw error;
}
```

| Error | When |
| --- | --- |
| `ValidationError` | The SDK was called incorrectly (empty API key, `limit: 0`, comma in a list filter, ...) — thrown before any request is made |
| `AuthenticationError` | 401 — missing/invalid API key |
| `NotFoundError` | 404, or a well-formed id that matches nothing |
| `RateLimitError` | 429 after retries exhausted (the API allows 100 requests / 10 min) |
| `ServerError` | 5xx after retries exhausted |
| `NetworkError` / `TimeoutError` | The request never completed |
| `ApiError` | Any other non-2xx status (base class of the four above) |

Rate limits (429), server errors (5xx), network failures, and timeouts are retried automatically with exponential backoff and jitter, honoring the API's `Retry-After` header. Configure with `maxRetries` (default 2, `0` disables).

## Running the demo

```bash
LOTR_API_KEY=your-key npm run demo
```

[examples/demo.ts](examples/demo.ts) walks through listing, filtering (equality, comparison, regex), fetching by id, movie quotes, manual and automatic pagination, and error handling against the live API.

## Testing

```bash
npm test                 # unit tests — offline, deterministic, no API key needed
npm run typecheck        # strict-mode type checking
LOTR_API_KEY=your-key npm run test:integration   # opt-in live smoke tests
```

The unit suite (49 tests) covers query serialization, the HTTP transport (auth, retries, timeouts, error mapping), resources, and pagination against a scripted `fetch` double — so it runs offline and never consumes your rate limit. The integration suite verifies the SDK's assumptions against the real API and is opt-in for the same reason.

## Known upstream API issues

Verified against the live API in July 2026:

- **Server-side sort is broken for `/movie` and `/quote`.** Any `sort` parameter — including the examples from the API's own documentation — makes those endpoints return HTTP 500 (`"Something went wrong."`). The same syntax works on `/book` and `/character`, confirming the SDK sends the correct format. The SDK keeps `sortBy`/`sortDirection` because it is the documented contract; until the API is fixed, expect a `ServerError` and sort client-side instead (see [examples/demo.ts](examples/demo.ts)).
- **Unknown ids return an empty 200, not a 404.** `GET /movie/{id}` with a well-formed but unknown id returns an empty result page with HTTP 200. The SDK converts this into a `NotFoundError` so callers get a consistent signal.
- **Commas in list filters cannot be escaped.** The API splits `oneOf`-style values on commas *after* URL-decoding, so a value containing a comma is unrepresentable; the SDK rejects such values with a `ValidationError`.

## Design

See [design.md](design.md) for the architecture, the reasoning behind the public API shape, and how to extend the SDK to the remaining endpoints (books, characters, chapters).
