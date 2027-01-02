---
id: "0275"
title: "github: a Retry-After header that holds a date is waited for, its 403 is a rate limit, and a past rate-limit reset is no delay"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])retryAfterMillis([^A-Za-z0-9_]|$)", "[Rr]etry-[Aa]fter", "x-ratelimit-reset", "(^|[^A-Za-z0-9_])RetryPolicy([^A-Za-z0-9_]|$)"]
---

- `retry-after` may hold seconds or an HTTP date. A date was ignored. It now gives `retryAfterMillis`, the time until that date, on `GitHubError` and `GitHubGraphQLError`. A date at or before now gives no delay from this header: the rate-limit reset is read instead, and without one the client uses its computed backoff.
- A 403 whose `retry-after` is a date, past or not, is kind `"rateLimited"`. It was `"unauthorized"`, so it was never retried and read as a credential problem.
- The client waits for the date and asks again, as it does for seconds. A date further away than the policy's `maxServerAdvisedDelay`, one minute by default, fails at once with the delay on the error.
- A 429 or a 5xx with a date waits for that date, where it used to wait for the computed backoff.
- A rate-limit reset (`x-ratelimit-remaining: 0` with `x-ratelimit-reset`) at or before now gives no `retryAfterMillis` either. It gave `0`, so a runner whose clock is ahead of GitHub's asked again at once, as often as the policy allows. The client now uses its computed backoff. The kind stays `"rateLimited"`.
- A test that expects `retryAfterMillis: 0`, or a retry that needs no clock movement, after a reset in the past fails now: give the reset a time still to come, or move `TestClock` past the backoff. Under `TestClock` the time starts at 0, so a reset taken from the real date is far in the future, as before.
- Every number form is read as before, so nothing changes for a `retry-after` in seconds.
- Delete code that parses the date from the error's `cause`, and check code that handles `"unauthorized"` for a throttled 403.
- It reaches every service and action runtime built on the client. `github-actions` applies because its GitHub layers use this client.
- No pattern finds a handler that only compares `kind` with `"unauthorized"`.
