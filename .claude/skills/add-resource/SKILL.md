---
name: add-resource
description: Scaffold a new API resource (e.g. books, characters, chapters) following this SDK's house pattern — model interface, resource class, client wiring, exports, and offline tests. Use when asked to add or extend endpoint coverage.
---

Add a new resource named after the plural entity (e.g. `BooksResource`), following the existing pattern exactly. Read src/resources/movies.ts first and mirror its style, doc comments, and naming.

1. **Model** — add the entity interface to src/types.ts. Match the API's wire field names. Mark patchy fields optional (`?`). Include `_id: string`.
2. **Resource** — create src/resources/<plural>.ts:
   - `const PATH = "/<singular>"` (the API uses singular paths).
   - Class `<Plural>Resource extends Resource` with: `list(options?)` → `listPage`, `get(id)` → `getById` (returns the item, throws NotFoundError on the empty-200 quirk), `all(options?)` → `iterate`, and any subresource methods (`quotes(id, options?)`) using encodeURIComponent on path ids.
3. **Wire** — add a readonly field + construction in src/client.ts; export class and types from src/index.ts.
4. **Tests** — add offline tests in test/ using mockFetch + envelope helpers: URL construction (with a filter), envelope→Page mapping, get-by-id unwrap, NotFoundError on empty envelope. Assert on exact URLs and returned payloads, not just request counts.
5. Finish with the `verify` skill (typecheck + tests + build). Do not touch the transport or serializer — resources never need to.
