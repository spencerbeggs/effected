---
id: "0269"
title: "github: dispatchAndWait fails RunTimeoutError, not a 408, and its timeout bounds the whole wait"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])dispatchAndWait([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PollOptions([^A-Za-z0-9_]|$)", "status[[:space:]]*[!=]==?[[:space:]]*408"]
---

- A run that has not finished in time fails with `RunTimeoutError` (`workflow`, `ref` and `timeout`, a `Duration`). It was a `GitHubError` of kind `"rejected"` with `status: 408`, which GitHub never sent. Handle it with `Effect.catchTag("RunTimeoutError", ...)`.
- The compiler finds a declared error type that leaves it out. It does not find a handler that matches `"rejected"` or `408`: that handler still compiles and no longer runs.
- The `message` is `workflow ci.yml did not finish within 5m`. It no longer starts with `WorkflowDispatch.dispatchAndWait failed (408):`.
- `poll.timeout` is now how long the wait lasts, from the dispatch's answer on. Before, it set a number of checks, `timeout / interval`, so the time the requests and their retries took came on top, and a request that never answered was waited for without end. A wait that used to succeed a little past its `timeout` now fails: raise `timeout` where a run finishes close to it.
- A request in progress when the time runs out is aborted. The run itself keeps going, as before: call `cancelRun` if you want it stopped.
- A `timeout` shorter than `interval` makes one check, where it made two.
- A `poll.interval` of zero, or less, fails with a `GitHubError` of kind `"refused"` and dispatches nothing. A zero interval used to poll without a pause and without an end. In a test, pass a real interval and drive `TestClock`.
- The `effected.github.attempts` attribute of the `dispatchAndWait` span is now the number of checks made. It was the number planned.
- The service can be held under any name. The search finds the method name, `PollOptions` and a comparison with 408, not a 408 held in a list or compared the other way round.
