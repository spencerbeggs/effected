---
id: "0059"
title: "@effected/engine, effected schema and the schema_* MCP tools: reports carry rules and action instead of published and policy, and --drift takes open|semantic|strict"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.21.0"
  "@effected/cli": ">=0.34.0"
  "@effected/mcp": ">=0.20.0"
  "@effected/plugin": ">=0.7.0"
detect: ["\"policy\"", "drift\\.policy", "\\.policy[^A-Za-z]", "\"published\"", "\\[policy ", "SchemaRun\\.run", "RunReport", "SchemaReport", "published schema[(]s[)] drifted"]
changesets: ["engine-drift-rules", "cli-drift-rules", "mcp-drift-rules"]
---

What `effected schema` reports changed shape, in the engine's classes, the `--format=json` document, the MCP result, the human lines and the step summary.

- `SchemaReport.published` and `SchemaReport.policy` are removed. Each schema carries `rules` (the resolved `{ annotations: { added, changed, removed }, contract }`) and `action` (`"write" | "bump" | "refuse"`); `verdict` is `drift` exactly when `action` is not `write`. A script that read `schemas[].published` or `schemas[].policy` from the JSON document or the MCP result reads `rules` / `action` instead.
- `RunReport.policy` is replaced by `override`, a `RunOverride` (`{ drift?, allow? }`) present only when a flag replaced the rules; in the JSON document `drift: { onDrift, policy? }` became `drift: { onDrift, override? }`. `RunOptions.policy` is `override`; `SchemaRunInput.drift` takes `"open" | "semantic" | "strict"` and gains `allow`. A program calling `SchemaRun.run` or building `RunOptions` fails to compile until updated.
- The MCP `drift` parameter takes `"open" | "semantic" | "strict"`; `"allow"` is refused as invalid params.
- The human report ends each schema line `[rules <label>]` (was `[policy <label>]`). A drift line says what the rules call for: `DRIFT contract at 1.2, needs a version bump → suggest 1.3` or `DRIFT contract, refused by its rules`. `DriftError`'s message is now `N schema(s) changed in a way their rules do not let write; nothing was written.`, one line per schema, then the ways out; its `drifted` entries gain `action`. The step summary's `published` column is `rules`. Update any test, grep or log matcher keyed on the old text, and gate on the exit code rather than the wording.

Exit codes are unchanged except for the refusal in the drift-rules default entry. Check the class fields against the installed `.d.ts`.
