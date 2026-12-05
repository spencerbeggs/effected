---
id: "0025"
title: "ProcessGuardControl has a new required member, useBeforeExit"
kind: breaking
shows: typed
applies:
  "@effected/kit": ">=0.18.0"
detect:
  - "ProcessGuardControl"
  - "markConnected:"
changesets: ["kit-telemetry-kit"]
---

`ProcessGuardControl` gained a required `useBeforeExit(next)`: it registers a hook the guard runs once before it exits on an uncaught exception or unhandled rejection, bounded to 2 seconds, so an application can flush its telemetry.

- A hand-written `ProcessGuardControl`, such as a test double, must add `useBeforeExit`. A no-op that ignores its argument is enough where the test does not exercise a crash.
- Code that only receives the control from the kit needs no change.

Check the member's signature against the installed `.d.ts`.
