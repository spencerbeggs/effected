---
"@effected/github-actions": patch
---

## Bug Fixes

`OidcTokenError`, and the cache and artifact errors, no longer quote a response body that is not JSON. The parse error in their cause chain now reads `invalid JSON` with the position, so a token returned as plain text cannot reach a log or a trace through the error's stack.
