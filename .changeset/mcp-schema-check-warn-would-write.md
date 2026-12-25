---
"@effected/mcp": minor
---

## Breaking Changes

### `schema check` under `warn` reports drift as stale

Under `onDrift: "warn"`, the `schema_check` tool now reports a drifted document that a build would write with the outcome `would-write`, not `drift`. The run's verdict is then `stale`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and `schema_build` is unchanged.

**Migration:** a client that found drifted documents by their `outcome` under `warn` must read `verdict` instead.
