---
"@effected/cli": patch
---

## Bug Fixes

- A warning whose failure is carried as the log entry's cause now prints that reason on stderr after the message. The entry itself no longer holds the error's text
- The debug line for a schemastore config that fails to load is now `the schemastore config failed to load`, with the error as its cause, not the error's stack as the message
