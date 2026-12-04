---
"@effected/mcp-kit": minor
---

## Breaking Changes

### Span and attribute names carry the `effected.mcp_kit` prefix

* `ToolReplay.wrap` is now `effected.mcp_kit.ToolReplay.wrap`
* The `mcp.tool.name` and `mcp.tool.replayed` attributes are now `effected.mcp_kit.tool_name` and `effected.mcp_kit.tool_replayed`

**Migration:** update any dashboard, alert or test that matches the old span name or attribute keys.

## Features

### `McpTelemetry.make`

A new helper wires an application's telemetry layer into an MCP server. `McpTelemetry.make({ layer, flush })` returns `{ layer, beforeExit }`: provide `layer` to the server, and pass `beforeExit` to `McpGuardedServer`. The helper forces logs to stderr, so an exporter warning can never reach stdout, the MCP protocol channel. One helper serves one server: building its layer a second time dies with a defect that says so.

### `McpGuardedServer.beforeExit`

`McpGuardedServer` takes an optional `beforeExit: () => Promise<void>`, run once before the guard exits on a crash, bounded to 2 seconds. Use it to flush telemetry so the spans of the failing request are not lost.
