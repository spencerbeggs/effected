---
id: "0004"
title: "effect/ai: MCP servers refuse malformed ids, invalid UTF-8 and oversized lines, and exit 1 when stdout fails"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.2"
detect: ["McpServer\\.layer(Stdio|Http)", "McpStdio\\.", "stdout\\.write *=", "spyOn\\(process\\.stdout"]
exclude: ["*.md"]
---

What a client of an MCP server sees changed. A test that sends raw JSON-RPC may need new expectations.

- A request whose `id` is not a string or a safe integer (`null`, `1.5`, `9007199254740993`), or that lacks `"jsonrpc": "2.0"`, is answered `-32600` with `id: null`. It was served (Effect-TS/effect#11991, #12097).
- A line that is not valid UTF-8, or is longer than the cap, is answered `-32700` and the server keeps reading. On 4.2.1 an oversized line got a `-32603`, and a message sent in the same write as its end was lost. The cap is 16 MiB, set with the new `maxBufferSize` option (#12097).
- When a write to stdout fails, the server logs it on stderr and exits 1 instead of retrying for ever (#12145). `McpStdio.teardown` from `@effected/mcp-kit` keeps that code only from the version its own entry names.
- The span of a `tools/call` that answers `isError` ends with an error status and an `error.type` (#11985). Expect dashboards and alerts to count those calls as failures.
- `McpServer.layerStdio` sends the default logger to stderr by itself (#12096). A logger built with `Logger.withConsoleLog` still writes on the wire.

If anything replaces `process.stdout.write`, its replacement must call the callback it is given: Effect now waits for the last write (#12145).
