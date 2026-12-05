---
"@effected/mcp-kit": minor
---

## Breaking Changes

### `ToolOutcome.envelope` requires `ok: true` on a success member

A success schema without `ok: true` is now a compile-time error, because a client testing `!result.ok` reads such a success as a failure. `McpToolAudit.check` also reports an envelope whose success member declares no required `ok: true`.

**Migration:** spread `...ToolOutcome.ok` into each success struct (every member of a union). A tool that deliberately has no `ok` passes `{ successWithoutOk: true }` to `ToolOutcome.envelope`, and the audit policy exempts it with `successWithoutOk: ["tool-name"]` (or `"any"`).

## Features

* `ToolFailure.line` renders untrusted text into one bounded, safe line, over `UntrustedText` from `@effected/kit`

Closes #1565. Part of #1566.
