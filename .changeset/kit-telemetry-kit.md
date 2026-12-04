---
"@effected/kit": minor
---

## Breaking Changes

### `ProcessGuardControl.useBeforeExit`

`ProcessGuardControl` has a new required member, `useBeforeExit(next: () => Promise<void>)`. It registers a hook the guard runs once before it exits on an uncaught exception or unhandled rejection, so an application can flush its telemetry. The process keeps serving until the hook settles or 2 seconds pass; a hook that rejects or times out writes one line to stderr and the exit proceeds.

**Migration:** a hand-written `ProcessGuardControl` implementation, such as a test double, must add `useBeforeExit`. Code that only receives the control from the kit needs no change.

### Span name carries the `effected.kit` prefix

`Exclusive.run` is now `effected.kit.Exclusive.run`. Update any dashboard, alert or test that matches the old name.

## Features

* The guard's host accepts an optional `setTimer`, so the before-exit bound can be driven by a test clock
