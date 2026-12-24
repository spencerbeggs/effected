---
"@effected/cli": minor
---

## Breaking Changes

### `schema check` under `warn` reports drift as stale

`effected schema check --on-drift=warn` now reports a drifted document that a build would write as `would-write`, not `drift`. The run is then `stale` and exits `1` where it could exit `0`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and `effected schema build` is unchanged.

**Migration:** run `effected schema build` and commit the result before the check. A script that read `outcome` for drift must read `verdict` instead.
