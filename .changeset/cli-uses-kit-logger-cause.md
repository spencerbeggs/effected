---
"@effected/cli": patch
---

## Bug Fixes

- A warning's reason on stderr now comes from `CliLogger` itself. An interrupt-only cause no longer adds `: interrupted`, and an entry with no message prints its reason without a leading colon
