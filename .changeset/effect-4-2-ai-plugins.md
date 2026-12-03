---
"@effected/ai-plugins": minor
---

## Features

The skills teach Effect 4.2. The `upgrade` ledger opens a new round with 14 entries for the 4.2 advance: the kit-wide `effect` `~4.2.0` requirement, `ChildProcessSpawner` handles needing `exitStatus`, `FileSystem.glob` taking a `PathFilter.Input`, `DirectoryNotEmpty` and the memfs removal change, the memfs recorder's glob paths, the `McpServer` result shapes, the stdio server changes, the `String` data-first overloads, core's `Yaml` and `Toml` parsers, the HTTP client and router changes, new required members on hand-built values, runtime fixes, new surfaces worth adopting, and the catalog plugin's 4.2 family.

The `effect` skill's module index lists `PathFilter`, `IgnoreFile`, `Supervisor`, `effect/testing` and `effect/ui`, and its `FileSystem` row describes the new `glob` input. The MCP pages say what core's stdio decoder now answers on its own (every malformed line but one over the size cap, which the `McpStdio` guard still answers correctly) and that a top-level string success is served as plain text with no `outputSchema` on every revision. The memfs page lists the full errno-to-tag map and the new `remove` behaviour. Every source citation is re-anchored to the new source.
