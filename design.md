# SDK Design

## Goals

1. **Feel native to TypeScript** — typed models, typed filters, async iterators; the compiler catches mistakes before the network does.
2. **Absorb the API's quirks so users don't have to** — the SDK is the one place that knows about the query-string dialect, the response envelope, and the odd corner cases.
3. **Extensible by construction** — only movies and quotes are implemented, but every layer is written as if all endpoints were: adding `/character` should be a ~20-line change.

## Architecture

```
LotrClient                      client.ts     — configuration, wiring
 ├── movies: MoviesResource     resources/    — one small class per API entity
 ├── quotes: QuotesResource                     (endpoint paths + model types only)
 │      └── Resource (base)     resources/base.ts — paging, get-by-id, iteration
 │             ├── buildQuery   query/        — filter DSL + wire-format serialization
 │             └── HttpTransport http/        — fetch, auth, retries, timeouts, errors
 └── errors                     http/errors.ts — typed error hierarchy
```

Each layer has one job and depends only on the layer below it:

- **Resources** declare *what* exists (paths, model types). They contain no HTTP, retry, or serialization logic — that's why `MoviesResource` is ~30 lines.
- **Query** turns declarative, typed filter objects into the API's query-string dialect. It is pure (no I/O), which makes it trivially testable.
- **Transport** is the only place HTTP happens. Auth, timeouts, retries, and error mapping are implemented once and inherited by every endpoint, present and future.

### Extending to the remaining endpoints

Adding `/character` would be:

```ts
export class CharactersResource extends Resource {
  list(options?: ListOptions<Character>) { return this.listPage<Character>("/character", options); }
  get(id: string)                        { return this.getById<Character>("/character", id); }
  quotes(id: string, options?: ListOptions<Quote>) { ... }
  all(options?: IterateOptions<Character>) { return this.iterate<Character>("/character", options); }
}
```

plus a `Character` interface and one line in `LotrClient`. Pagination, filtering, retries, and error handling come along for free. This is the "write it as if you were implementing all endpoints" requirement made concrete.

## Key decisions

### Typed filter DSL instead of raw query strings

The API filters by casting URL expressions to MongoDB lookups (`?budgetInMillions<100`, `?name=/king/i`). Exposing that directly would mean users hand-assemble strings — easy to get wrong (encoding, operator placement) and impossible to type-check. Instead:

```ts
client.movies.list({ filter: { runtimeInMinutes: gte(160), name: matches(/king/i) } });
```

- Filter keys are constrained to the model's fields (`Filter<Movie>`), so typos fail at compile time.
- Bare values (`{ name: "The Two Towers" }`) and bare RegExps are accepted as shorthands for `eq`/`matches`, keeping simple cases terse.
- Conditions are plain data (`{ operator, value }`); serialization lives in one module. If the API's dialect ever changes, only `serialize.ts` changes.

I read the API's backend source ([gitfrosh/lotr-api](https://github.com/gitfrosh/lotr-api)) to pin down the parsing rules rather than guessing from the docs. Two findings shaped the serializer:

- The server parses the raw query string with `qs`, which **URL-decodes keys and values** — so the SDK percent-encodes values (spaces, `&`, unicode, slashes inside regex patterns) while leaving operator characters raw. `name=matches(/either\/or/)` works.
- The server splits list values on commas **after** decoding, so a comma inside a `oneOf` value is unrepresentable. The SDK throws a `ValidationError` instead of silently sending a filter that matches the wrong records ("fail loudly over fail wrong").

### `Page<T>` + async iterators for pagination

`list()` returns one page with its metadata (`items`, `total`, `page`, `pages`) — the caller stays in control of request volume, which matters under a 100-requests-per-10-minutes rate limit. For "just give me everything matching X", `all()` returns an async generator that fetches pages lazily and stops requesting the moment the consumer stops iterating (`break` after 8 items on page 1 → exactly 1 request). The envelope's MongoDB-flavored `docs` is renamed to `items`; otherwise field names match the wire format so knowledge transfers between SDK and API docs.

### `get(id)` returns the item, not an envelope — and 404s honestly

`GET /movie/{id}` actually returns a *paginated envelope* containing one document — and an **empty envelope with HTTP 200** when the id is well-formed but matches nothing. Returning that shape would push a weird API artifact onto every caller. The SDK unwraps the envelope and converts the empty case into a `NotFoundError`, so "not found" is one consistent, catchable signal regardless of how the API expresses it.

### Error hierarchy instead of status codes

Every SDK failure extends `LotrError`; API failures extend `ApiError` with `status` and the parsed body; specific subclasses (`AuthenticationError`, `NotFoundError`, `RateLimitError`, `ServerError`) let callers branch with `instanceof` instead of string-matching. Client-side misuse (`limit: 0`, empty API key) throws `ValidationError` *before* any request is made — the error surfaces at the call site with a clear message, not as a confusing API response.

### Retries in the transport

429s, 5xxs, network failures, and timeouts are retried (default 2 retries) with exponential backoff, full jitter, and respect for `Retry-After`. 4xx client errors are never retried — repeating a bad request can't fix it. Retrying lives in the transport so every endpoint inherits identical behavior and it's testable in isolation via an injectable `sleep`.

### Zero runtime dependencies

The SDK uses the platform's `fetch` (Node 18+, browsers, Deno, Bun) and nothing else. For an SDK — code that lives inside *other people's* dependency trees — every dependency is a supply-chain and version-conflict liability. `fetch` is also injectable via config, which is how the entire unit suite runs offline against a scripted double, and how a consumer could add logging or a proxy without forking.

### Sort options as two typed fields

`sortBy` is typed as `keyof Model`, so `sortBy: "runtme"` is a compile error — the same safety story as filters. The wire format (`sort=name:asc`) is an implementation detail the user never sees.

While verifying the SDK against the live API, I found that **the API's sort feature is currently broken for `/movie` and `/quote`** — any `sort` parameter, including the documentation's own examples, produces an HTTP 500. The identical syntax works on `/book` and `/character`, which isolates the bug to the server, not the SDK's serialization. I chose to keep the sort feature (it is the documented contract, it will work when the upstream bug is fixed, and it already works for the endpoints a future `BooksResource`/`CharactersResource` would add), to document the issue prominently in the README, and to make the integration test assert *either* correct sorting *or* the known `ServerError` — so the suite is green today and will stay green the day the API is fixed.

## Testing strategy

- **Unit tests (49, offline, deterministic)** — the default `npm test`. Query serialization is tested exhaustively (every operator, encoding edge cases, validation failures). The transport is tested against a scripted `fetch` double using the real `Response` class: auth headers, error mapping per status, retry schedules (including `Retry-After`), no-retry-on-4xx, timeouts. Resources are tested through the public `LotrClient` so the tests exercise the same wiring users do.
- **Integration tests (opt-in)** — `npm run test:integration` with a real key verifies the SDK's assumptions against the live API: filter/sort behavior, the empty-envelope 404 case, auto-pagination. Opt-in keeps CI deterministic and protects the shared rate limit.
- The mock `fetch` records every request, so tests assert on *observable behavior* (exact URLs sent, headers, attempt counts) rather than implementation internals — refactoring the internals won't break the suite.

## Trade-offs and non-goals

- **No response validation** (e.g. zod). The API is stable and small; a schema library would be the SDK's only dependency and would tax every consumer for a marginal safety gain. The types document the contract; the integration suite verifies it.
- **No client-side rate-limit budgeting.** The SDK reacts to 429s (retry + `RateLimitError` with `retryAfterSeconds`) rather than pre-emptively throttling; a token-bucket would add state and configuration for a policy that's really the application's decision.
- **`quotes` appears both as `client.quotes` and `client.movies.quotes(movieId)`** — mirroring the two API routes. Both go through the same serializer and transport, so the duplication is one line of path construction.
- **Read-only by design.** The API is read-only, so the transport only implements `get`; adding verbs later is additive.
