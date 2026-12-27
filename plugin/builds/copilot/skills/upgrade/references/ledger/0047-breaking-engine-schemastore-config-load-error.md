---
id: "0047"
title: "engine: ConfigLoadError is SchemastoreConfigLoadError, and RunOptions is RunnerOptions"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.30.0"
  "@effected/cli": ">=0.41.0"
  "@effected/plugin": ">=0.20.0"
detect: ["(^|[^A-Za-z0-9_$])(ConfigLoadError|RunOptions)[^A-Za-z0-9_$].*from [\"']@effected/engine/schema[\"']", "ConfigLoadError"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["engine-config-load-error-rename", "cli-config-load-error-line"]
---

- `@effected/engine/schema` renames `ConfigLoadError` to `SchemastoreConfigLoadError`. The `_tag` and the Schema identifier change with it. Rename the import, and change a `catchTag("ConfigLoadError")`, a `catchTags` key or a `_tag` comparison to the new tag wherever the error comes from the engine's schema run.
- `@effected/config-file` still ships its own `ConfigLoadError` type. The second pattern matches both: act only where the name comes from `@effected/engine/schema`, and the compiler finds only the import, not a tag string.
- `effected schema` prints `✗ SchemastoreConfigLoadError: …` on stderr when `schemastore.config.ts` fails to load, where it printed `✗ ConfigLoadError: …`. Update a script or CI step that matches that text. The exit code is still 2.
- `RunOptions` from `@effected/engine/schema`, the input of `Runner.run`, is `RunnerOptions`. `RunOptions` from `@effected/commands` keeps its name.
- A consumer that runs the tool through its carrier `@effected/plugin` has neither package in its lockfile, and the stderr line changes for it all the same.
