---
id: "0279"
title: "github: CheckRun.complete and update answer the run, and completeRef and updateRef are gone"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])(completeRef|updateRef)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])CheckRun[.](layer|layerTest|makeTest|pipe|use)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])yield[*][[:space:]]+CheckRun([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])CheckRunShape([^A-Za-z0-9_]|$)"]
---

- `completeRef(...)` is `complete(...)` and `updateRef(...)` is `update(...)`, with the same arguments. Both answer a `CheckRun.CheckRunRef`, the run as GitHub reports it after the write.
- The typecheck finds both removed names, and a test double that stubs `complete` or `update` with `Effect.void` (answer `CheckRun.CheckRunRef.make({ id, name, url, status })`). A place that declares the result as `Effect<void, ...>` still compiles and needs no change.
- **The typecheck does not find the new failure.** `complete` and `update` now fail with a `GitHubError` of kind `"decode"` when GitHub's answer cannot be read. They used to succeed on it. The write has landed by then: the run is concluded or updated. Where the write is all you need, catch that kind: `Effect.catchIf((error) => error.kind === "decode", () => Effect.void)`. Do not send the write again because of it.
- A fixture or recorded reply for the PATCH must hold a whole run: at least `id`, `name` and a `status` GitHub documents. An empty body used to be enough.
- `withCheckRun` does not read the answer to its conclusion and never fails on one, as before.
- The spans `effected.github.CheckRun.completeRef` and `effected.github.CheckRun.updateRef` are `effected.github.CheckRun.complete` and `effected.github.CheckRun.update`, and the `operation` of a decode failure is `CheckRun.complete` or `CheckRun.update`. Change a dashboard, an alert or a test that names the old ones.
- No pattern finds a call through a service held under another name that only calls `complete` or `update`: look at each file that names `CheckRun`.
