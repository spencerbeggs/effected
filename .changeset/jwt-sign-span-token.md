---
"@effected/jwt": patch
---

## Bug Fixes

- **Security:** the `effected.jwt.Jws.sign` span, which `Jwt.sign` also records, no longer ends with the signed token. An application that exported traces was sending every token it signed to its tracing backend, a GitHub App's JWT minted through `@effected/github` included. What `sign` returns does not change
