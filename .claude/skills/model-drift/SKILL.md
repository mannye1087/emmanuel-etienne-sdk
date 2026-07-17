---
name: model-drift
description: Detect drift between the live API's actual response fields and the SDK's model interfaces (Movie, Quote, Character). Reports new, missing, or type-changed fields, then applies model/test/doc updates only on explicit approval. Use when the upstream API may have evolved, before releases, or on a schedule. Requires LOTR_API_KEY.
---

Compare what the API actually returns against what our models declare. Report first; change nothing without approval.

## Detect

1. Fetch a field sample per resource (3 requests total, well within the 100/10-min budget):
   - `GET /movie?limit=100`, `GET /quote?limit=100`, `GET /character?limit=100`
2. For each resource, take the UNION of keys across all returned docs (single-doc samples miss sparse fields — characters especially), and infer each field's type from observed values. Note fields that are absent on some docs (candidates for optional `?`).
3. Parse the corresponding interfaces in `src/types.ts` and diff:
   - **NEW** — field on the wire, not in the model
   - **MISSING** — field in the model, never observed on the wire (check limit-sample caveat before declaring)
   - **TYPE MISMATCH** — model says X, wire says Y
   - **OPTIONALITY** — model says required but field is absent on some docs (or vice versa)

## Report

A table per resource: field · wire type/presence · model declaration · verdict. End with a one-line summary: "N drifts found" or "models match the wire." STOP HERE and wait for approval.

## Apply (only when explicitly approved)

- Update the interface in `src/types.ts`: new fields as optional unless observed on every doc; JSDoc noting sparse population where relevant. Never remove a declared field without flagging it as a breaking-change decision for the user.
- Update affected test fixtures in `test/` and the field lists in CLAUDE.md if they enumerate models.
- Run the `verify` skill and report results.

Ignore `__v`, `createdAt`, `updatedAt` style Mongo/mongoose bookkeeping fields unless the user asks to model them.
