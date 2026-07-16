# lotr-sdk — agent guide

TypeScript SDK for The One API (the-one-api.dev/v2), covering movie and quote endpoints.

## Architecture (three layers — respect the boundaries)

- `src/resources/` — what exists: endpoint paths + model types only. No HTTP, no serialization. New endpoints extend `Resource` (see base.ts) and are ~20 lines.
- `src/query/` — typed filter DSL (filter.ts, pure data) and its serialization to the API's query dialect (serialize.ts — the ONLY module that knows the wire format).
- `src/http/` — the only place HTTP happens: auth, per-attempt timeout, retries with backoff/jitter/Retry-After, error mapping (errors.ts hierarchy).

## Hard rules

- **Zero runtime dependencies.** Never add one. Platform `fetch` only (injectable via config).
- **Unit tests stay offline** — scripted fetch double (test/helpers/mockFetch.ts), no network, no API key. Live tests go in test/integration.test.ts (opt-in via RUN_INTEGRATION=1).
- **No breaking changes** to public API — users depend on current behavior. New capability = opt-in config or new method.
- **Fail loud, not wrong**: unrepresentable input throws ValidationError before any request.
- Encode data, never syntax: percent-encode values; filter operators (`<`, `>=`, `!=`, commas, regex slashes) stay raw.
- After any change: `npm run typecheck && npm test` must be green before calling it done.

## Commands

- `npm test` — 49 offline unit tests (~200 ms)
- `npm run typecheck` — tsc --noEmit, strict
- `npm run demo` — live walkthrough (needs LOTR_API_KEY)
- `RUN_INTEGRATION=1 LOTR_API_KEY=... npm test` — live smoke tests
- `npm run build` — tsup → dist (ESM + CJS + d.ts)

## API quirks (verified against backend source, gitfrosh/lotr-api)

- Server parses the RAW query string (qs + mongoose-query-parser); values are URL-decoded server-side; list values split on commas AFTER decoding → commas in list values are unrepresentable (SDK rejects them).
- Real default page limit is 1000 (docs claim 10). `all()` without a limit already paginates efficiently.
- `GET /{resource}/{unknown-valid-id}` returns an EMPTY envelope with HTTP 200 → SDK converts to NotFoundError.
- Server-side `sort` currently returns HTTP 500 on /movie and /quote (works on /book, /character) — documented in README known-issues; integration test accepts either outcome.
- Rate limit: 100 requests / 10 minutes. Retries honor Retry-After.
