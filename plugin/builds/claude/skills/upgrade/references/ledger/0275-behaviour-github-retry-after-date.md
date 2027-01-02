---
id: "0275"
title: "github: a Retry-After header that holds a date is waited for, and its 403 is a rate limit"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])retryAfterMillis([^A-Za-z0-9_]|$)", "[Rr]etry-[Aa]fter", "(^|[^A-Za-z0-9_])RetryPolicy([^A-Za-z0-9_]|$)"]
---

- `retry-after` may hold seconds or an HTTP date. A date was ignored. It now gives `retryAfterMillis`, the time until that date, on `GitHubError` and `GitHubGraphQLError`. A date at or before now gives no delay from this header: the rate-limit reset is read instead, and without one the client uses its computed backoff.
- A 403 whose `retry-after` is a date, past or not, is kind `"rateLimited"`. It was `"unauthorized"`, so it was never retried and read as a credential problem.
- The client waits for the date and asks again, as it does for seconds. A date further away than the policy's `maxServerAdvisedDelay`, one minute by default, fails at once with the delay on the error.
- A 429 or a 5xx with a date waits for that date, where it used to wait for the computed backoff.
- Every number form is read as before, so nothing changes for a server that sends seconds.
- Delete code that parses the date from the error's `cause`, and check code that handles `"unauthorized"` for a throttled 403.
- It reaches every service and action runtime built on the client. `github-actions` applies because its GitHub layers use this client.
- No pattern finds a handler that only compares `kind` with `"unauthorized"`.
