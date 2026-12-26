---
"@effected/mcp": minor
---

## Breaking Changes

The output schema of the `schema_check` and `schema_build` tools names the line diff definition `$defs.DocumentLineDiffEncoded`, in place of `DocumentDiffEncoded`. The result payloads are unchanged.

**Migration:** only a client that looks the definition up by name, or generates types from it, needs to rename that reference.
