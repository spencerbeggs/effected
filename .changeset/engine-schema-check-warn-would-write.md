---
"@effected/engine": minor
---

## Breaking Changes

### `schema check` under `warn` reports drift as stale

A schema run under `onDrift: "warn"` in check mode now reports a drifted document that a build would write with the outcome `would-write`, not `drift`. The run's verdict is then `stale`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and a build is unchanged.

**Migration:** code that found drifted documents by `outcome === "drift"` under `warn` must read the schema's `verdict` instead. A check that should pass must have the documents built first.
