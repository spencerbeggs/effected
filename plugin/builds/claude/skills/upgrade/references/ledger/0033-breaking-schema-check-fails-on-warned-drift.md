---
id: "0033"
title: "effected schema check fails on a drift that --on-drift=warn would write"
kind: breaking
shows: behavioural
applies:
  "@effected/engine": ">=0.30.0"
  "@effected/cli": ">=0.41.0"
  "@effected/mcp": ">=0.22.0"
  "@effected/plugin": ">=0.20.0"
detect: ["on-drift", "onDrift", "schema check", "schema_check"]
closes: ["#1551"]
changesets: ["engine-schema-check-warn-would-write", "cli-schema-check-warn-would-write", "mcp-schema-check-warn-would-write"]
---

Under `--on-drift=warn` (`onDrift: "warn"`), `effected schema check` and the `schema_check` tool report a drifted document that a build would write as outcome `would-write`. The run's verdict is `stale` and the command exits 1. It could exit 0 before, and its count left the document out. `build` is unchanged.

- Find each CI step or script that runs `schema check` with the warn policy. It fails now wherever a published document has drifted: run `effected schema build` and commit the result, or bump the schema's version.
- Find code that reads the JSON or MCP result for `outcome: "drift"` to detect a warned drift. Read the schema's own `verdict`, which stays `drift`.
