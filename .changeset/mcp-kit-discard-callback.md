---
"@effected/mcp-kit": patch
---

## Bug Fixes

`StdioCapture.discard` calls a write's callback with `null`, so Node's `Console` no longer reads every discarded line as a failed write.
