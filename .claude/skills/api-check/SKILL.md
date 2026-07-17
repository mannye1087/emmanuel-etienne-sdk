---
name: api-check
description: Probe the live One API and verify that every quirk documented in the README and CLAUDE.md still holds (sort bug, default limit, empty-200 for unknown ids, auth error shape). Use before demos, interviews, or releases to keep documentation honest. Requires LOTR_API_KEY in the environment.
---

Probe the live API with curl and compare reality against our documented behavior. Do not use the SDK for these probes — raw curl keeps the check independent of our own code.

Run each probe with `-H "Authorization: Bearer $LOTR_API_KEY"` against `https://the-one-api.dev/v2`:

1. **Sort bug (documented: HTTP 500 on /movie and /quote, works on /book and /character):**
   - `GET /movie?sort=name:asc` — documented: `{"success":false,"message":"Something went wrong."}`
   - `GET /book?sort=name:asc` — documented: 200 with sorted docs
2. **Real default limit (documented: 1000, not the docs' claimed 10):** `GET /movie` with no params — check the `limit` field in the envelope.
3. **Unknown-id behavior (documented: empty envelope, HTTP 200):** `GET /movie/5cd95395de30eff6ebccde00` — expect 200 with `"docs":[]`.
4. **Auth error shape (documented: 401 `{"success":false,"message":"Unauthorized."}`):** `GET /movie` with no Authorization header.
5. Note any rate-limit headers present on responses (report them; we document the limit as 100 req/10 min).

Budget: this uses ~5 requests of the 100/10-min allowance. Do not loop or retry probes.

Report a table: probe · documented behavior · observed behavior · MATCH or DRIFT. If anything drifted, say so plainly and list which files need updating (README.md "Known upstream API issues", CLAUDE.md quirks section, and the integration test's comments) — but do not edit them without being asked.
