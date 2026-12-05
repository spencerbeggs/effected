---
id: "0036"
title: "ToolOutcome.envelope rejects a success member without ok: true"
kind: breaking
shows: typed
applies:
  "@effected/mcp-kit": ">=0.20.0"
detect:
  - "ToolOutcome\\.envelope"
  - "McpToolAudit"
closes: [1565]
changesets: ["mcp-kit-envelope-ok-line"]
---

`ToolOutcome.envelope` is now a compile-time error when the success schema's encoded shape has no `ok: true`, and the error text says so. A client testing `!result.ok` reads such a success as a failure. `McpToolAudit.check` reports the same thing from the served `outputSchema`, by default and under every policy.

- For each call the search finds, spread `...ToolOutcome.ok` into the success struct, and into every member when the success schema is a union.
- A result whose shape is fixed elsewhere (a report another program also prints) opts out: pass `{ successWithoutOk: true }` in the options of `ToolOutcome.envelope`, beside `identifier` and `description`.
- The audit is the part only a test finds. It reports any served union with an `{ ok: false, error }` member whose other members declare no required `ok: true`, a hand-built one included. Exempt a tool built with the option by naming it in the policy's `successWithoutOk` list, or pass `"any"` to switch the check off.
- A success schema typed `any` passes the compiler unseen; the audit is what catches it.
