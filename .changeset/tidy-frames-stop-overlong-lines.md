---
"@effected/mcp-kit": patch
---

## Bug Fixes

* `McpProcess` and `McpHarness` no longer buffer an unbounded stdout line from a spawned server. A line longer than core's stdio frame cap is reported once as the typed `NotJsonRpc` failure, and reading resumes at the next line.
