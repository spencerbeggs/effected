---
id: "0058"
title: "McpResourceSet reconciles runtime resources, and McpHarness can settle and count what a server sent"
kind: adopt
shows: none
applies:
  "@effected/mcp-kit": ">=0.21.0"
detect:
  - "McpServer\\.resource\\(|registerResource"
  - "resources/list_changed"
  - "McpHarness"
exclude:
  - "*.md"
closes: [1584]
changesets: ["mcp-kit-resource-set-harness"]
---

Consider these where the search finds a server that registers resources for things that come and go while it runs and keeps its own record of what it registered, or an MCP test that sleeps before asserting on notifications. Check each against the installed package's `.d.ts`.

- `McpResourceSet.make()` gives a set bound to the server. Hand `reconcile` the entries that should exist now, each a URI, its listing fields and the effect that produces a read. It registers the new ones, registers again the ones whose listing changed, removes the ones that are gone, and announces a list change to clients only when something changed.
- `reconcile` answers what it did: the `added`, `changed`, `removed` and `unchanged` URIs. Content is never compared; it is produced on each read.
- A removed resource reads as an unknown resource, and `listed` answers the URIs the set holds now.
- A server with a fixed set of resources keeps registering them directly.
- In tests, `McpHarness` from the package's testing entry gains `settle`, which waits until the server has nothing more in flight, `receivedCount(method)`, the cumulative count of messages of one method after a settle, and `receivedSoFar`, the messages as they stand. Use `settle` then `receivedCount` in place of a fixed delay, above all before asserting that something was not sent.
