---
id: "0276"
title: "github: withCheckRun interrupted while it creates the run waits up to ten seconds, and concludes it"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])withCheckRun([^A-Za-z0-9_]|$)"]
---

- An interrupt that arrives while `withCheckRun` creates its run waits up to ten seconds for GitHub's answer. A run answered in that time is concluded `"cancelled"` without starting `use`. It used to stop at once, and a run GitHub had already stored stayed in progress for ever.
- After ten seconds the create is stopped, retries included, and the interrupt goes through. A run GitHub stored but did not answer for in that time still stays in progress.
- `Effect.timeout`, `Effect.race` or a cancelled job around `withCheckRun` can therefore take up to ten seconds longer to return, plus the request that concludes the run. That request has no limit, as before.
- A test that interrupts the bracket during the create sees a second request, which concludes the run, when the create answers. When it never answers, advance `TestClock` by ten seconds or the test hangs.
- The create runs on its own fiber. A test double that interrupts the fiber it runs on no longer interrupts the bracket.
- `use` is as interruptible as before. `CheckRun.create` on its own is unchanged.
- Keep a clean-up step that looks for runs stuck in progress after a cancelled job if an unanswered create matters to you.
