---
id: "0006"
title: "effect: McpServer serves string-rooted tools as plain text and reports server-generated tool errors uniformly"
kind: breaking
shows: behavioural
applies:
  "effect": ">=4.2.0"
detect: ["McpServer", "McpSchema\\.InputRequired", "failureMode", "success: *Schema\\.String"]
---

Several `McpServer` result shapes changed. The compiler finds none of them; a test against a served `tools/list` or `tools/call` does.

- A toolkit tool whose success schema is a top-level string (`Schema.String`) is served with no `outputSchema` and no `structuredContent` on every protocol revision: its result is one text block. A client of such a tool on 2026-07-28 must omit `schema` from `McpClient.callTool` and read `content`. To keep a typed result, wrap the string in a `Schema.Struct`.
- A tool whose success encodes only an absent result (`Schema.Void`, `Schema.Undefined`) no longer lists an `outputSchema`.
- In `failureMode: "return"`, an undeclared failure now gets a generic error message, as in `"error"` mode. Declare the failures a client should read.
- Server-generated tool error results carry `_meta["website.effect/toolError"]`, decoded with `McpSchema.ToolErrorInfo`, which classifies them as `failure`, `invalidInput` or `internal`.
- `McpSchema.InputRequired` is a schema class whose constructor validates its fields and throws on invalid ones, and a declared `failure: McpSchema.InputRequired` is returned as an `input_required` result. A `Schema.instanceOf(McpSchema.InputRequired)` failure has no JSON codec: declare `McpSchema.InputRequired` itself.
- Find tests or audits that asserted a string tool's `outputSchema` or `structuredContent`, or an undeclared failure's message, and update them.

Check against the installed `effect/ai` `McpServer` and `McpSchema` `.d.ts`.
