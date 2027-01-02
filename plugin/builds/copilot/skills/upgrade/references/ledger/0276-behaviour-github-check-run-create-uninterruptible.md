---
id: "0276"
title: "github: withCheckRun cannot be interrupted while it creates the run, so no run is left in progress"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])withCheckRun([^A-Za-z0-9_]|$)"]
---

- An interrupt that arrives while `withCheckRun` creates its run waits for GitHub's answer, then concludes the run `"cancelled"` without starting `use`. It used to stop at once, and a run GitHub had already stored stayed in progress for ever.
- The wait covers the create's retries. Under the default `RetryPolicy` that can be up to four more attempts, each after a server-advised delay of up to a minute.
- `Effect.timeout`, `Effect.race` or a cancelled job around `withCheckRun` can therefore take longer to return. Give the client a smaller `maxRetries` or `maxServerAdvisedDelay` where that matters.
- A test that interrupts the bracket during the create and expects one request now sees a second, which concludes the run. A test whose create never answers now hangs when it interrupts: let the create answer.
- `use` is as interruptible as before. `CheckRun.create` on its own is unchanged.
- Delete a clean-up step that looks for runs stuck in progress after a cancelled job, if this was its only cause.
