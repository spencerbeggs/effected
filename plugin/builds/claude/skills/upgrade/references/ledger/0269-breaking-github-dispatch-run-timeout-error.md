---
id: "0269"
title: "github: dispatchAndWait fails RunTimeoutError, not a 408, and its timeout counts the requests"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])dispatchAndWait([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PollOptions([^A-Za-z0-9_]|$)", "status[[:space:]]*[!=]==?[[:space:]]*408"]
---

- A run that has not finished in time fails with `WorkflowDispatch.RunTimeoutError` (`workflow`, `ref` and `timeout`, a `Duration`). It was a `GitHubError` of kind `"rejected"` with `status: 408`, which GitHub never sent. Handle it with `Effect.catchTag("RunTimeoutError", ...)`.
- The compiler finds a declared error type that leaves it out. It does not find a handler that matches `"rejected"` or `408`: that handler still compiles and no longer runs.
- The `message` is `workflow ci.yml was not seen to finish within 5m`. It no longer starts with `WorkflowDispatch.dispatchAndWait failed (408):`.
- `poll.timeout` is now a length of time, from the dispatch's answer on. Before, it set a number of checks, `timeout / interval`, so the time the requests and their retries took came on top, and a request that never answered was waited for without end. A wait that used to succeed well past its `timeout` now fails: raise `timeout` where a run finishes close to it.
- One last check is made when the time runs out, so a run that finished in time is found whatever the `interval`. It is a single request, not retried, and gets ten seconds at most, the mint of a new App token and its retries included, so the wait can end up to ten seconds after `timeout`. When it gets no answer, or a 5xx or a rate limit, its mint included, the wait fails with `RunTimeoutError`.
- A request in progress when the time runs out is aborted for the last check. The run itself keeps going, as before: call `cancelRun` if you want it stopped.
- A `timeout` that is not a multiple of `interval` makes its last check at the `timeout`, not at the multiple before it or after it. A test that counts requests can see one more or one fewer.
- A `poll.interval` of zero, or less, fails with a `GitHubError` of kind `"refused"` and dispatches nothing. A zero interval used to poll without a pause and without an end. In a test, pass a real interval and drive `TestClock`.
- A `poll.timeout` of zero, or less, fails the same way. It used to dispatch and make two checks. To dispatch without waiting, call `dispatchWithRun`.
- The `effected.github.attempts` attribute of the `dispatchAndWait` span is now the number of checks made. It was the number planned.
- The service can be held under any name. The search finds the method name, `PollOptions` and a comparison with 408, not a 408 held in a list or compared the other way round.
