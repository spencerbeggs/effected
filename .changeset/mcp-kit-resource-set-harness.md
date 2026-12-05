---
"@effected/mcp-kit": minor
---

## Features

### `McpResourceSet`

A new `McpResourceSet` keeps a server's MCP resources in step with a desired list. Each `reconcile` adds, changes and removes resources by URI and announces a change to clients only when something changed. `McpResourceEntry` describes one resource (its URI, listing metadata and the effect that produces a read), and `McpResourceSetChange` reports what a reconcile did.

### `McpHarness` observes what a server sent

`McpHarness` gains `receivedSoFar`, `receivedCount` and `settle`, so a test can read the messages the server has sent without waiting on a fixed delay.
