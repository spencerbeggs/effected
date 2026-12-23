---
"@effected/mcp-kit": patch
---

## Bug Fixes

- `McpStdio.teardown` keeps the exit code core gives the interrupt that ends a session, so on Effect 4.2.2 a server whose stdout failed exits 1. It exited 0, which a host reads as a clean stop
- `McpStdio.layer` ends the session with exit 1 when it cannot write its own reply to a malformed line. Core read that as a stdin failure and retried it, so the server kept running with a dead stdout
- `McpStdio.layer` answers a stdin line that is not valid UTF-8 with a `-32700` parse error. It replaced the invalid bytes with U+FFFD and served the line as a request
- `McpStdio.layer` counts the 16 MiB cap on a stdin line in bytes, as core does. It counted UTF-16 code units
