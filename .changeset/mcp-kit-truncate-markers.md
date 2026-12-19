---
"@effected/mcp-kit": patch
---

## Bug Fixes

* `ToolFailure.truncate` no longer cuts a `<U+202E>` marker in half. It drops a marker that does not fit whole.
* `ToolFailure.truncate` with a negative limit returns the ellipsis alone instead of most of the value.
