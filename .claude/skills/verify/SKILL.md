---
name: verify
description: Full verification pass for the SDK — typecheck, offline unit tests, and build. Use before declaring any change done, opening a PR, or demoing. Optionally runs the live integration suite when RUN_INTEGRATION=1 and LOTR_API_KEY are available.
---

Run the SDK's verification pipeline and report results honestly:

1. `npm run typecheck` — must be clean. If it fails, report each error with file:line and stop.
2. `npm test` — all unit tests must pass offline. If any fail, show the failing assertion output verbatim; do not summarize failures away.
3. `npm run build` — must produce dist/ without errors.
4. If the environment has LOTR_API_KEY set and the user asked for live verification: `RUN_INTEGRATION=1 npm test -- test/integration.test.ts`. Note that the known upstream sort bug (500 on /movie and /quote sort) is an accepted outcome in these tests.

Report as a short checklist with pass/fail per step. Never claim "done" or "green" without having actually run the commands in this session.
