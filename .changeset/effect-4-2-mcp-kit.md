---
"@effected/mcp-kit": minor
---

## Breaking Changes

Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## Documentation

* `McpToolAudit.check` documents that a tool whose success schema is a top-level string is served as plain text with no `outputSchema` on every revision, so `objectRootedOutput` has nothing to flag for it.
