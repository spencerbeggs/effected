---
"@effected/jwt": patch
---

## Bug Fixes

* `JwksResolver` and `TestIssuer` accept `http://[::1]` as an issuer on this machine, as they do `http://localhost` and `http://127.0.0.1`
