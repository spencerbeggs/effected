---
id: "0038"
title: "engine: the schema report's DocumentDiff is DocumentLineDiff"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.30.0"
  "@effected/mcp": ">=0.22.0"
  "@effected/plugin": ">=0.20.0"
detect: ["DocumentDiff([^A-Za-z].*)?from [\"']@effected/engine/schema[\"']", "DocumentDiffEncoded"]
exclude: ["*.md"]
closes: ["#1822"]
changesets: ["engine-line-diff-and-build-error-rename", "mcp-line-diff-schema-name"]
---

- `@effected/engine/schema` renames its `DocumentDiff` class, the line diff a schema run reports (`hunks`, `unified`), to `DocumentLineDiff`. Rename the import and every use. A `DocumentDiff` imported from `@effected/schemastore` is a different class and keeps its name.
- The pattern finds single-line imports. Also read every multi-line import from `@effected/engine/schema`.
- The `schema_check` and `schema_build` MCP tools name the definition `DocumentLineDiffEncoded` in their output schema, where it was `DocumentDiffEncoded`. The result payload is unchanged. Update only code that reads the output schema's `$defs` by that key.
- A consumer that runs the tool through its carrier `@effected/plugin` has neither package in its lockfile, and the MCP output schema changes for it all the same.
