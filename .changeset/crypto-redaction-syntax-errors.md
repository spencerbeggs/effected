---
"@effected/crypto": patch
---

## Bug Fixes

- **Security:** `HttpRedaction.cause` and `HttpRedaction.error` no longer pass along a JSON parse error's quote of the response body, which could be a token. A `SyntaxError` is replaced by one that quotes nothing, usually `invalid JSON` with the position when the engine gives one
- `HttpRedaction.cause` and `HttpRedaction.error` no longer throw on an aborted or timed-out request (`AbortError`, `TimeoutError`) or on a value that cannot be read, which had turned a typed failure into a defect
