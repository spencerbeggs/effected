---
"@effected/mcp-kit": patch
---

## Bug Fixes

`ToolFailure.message` and `ToolRefusal.refuse` no longer run a reason into its remediation. A reason or hint without terminal punctuation is ended with a period before what follows it, and a trailing `:`, `;` or `,` is replaced by that period. Parts are trimmed, and the last part keeps the punctuation it was given.
