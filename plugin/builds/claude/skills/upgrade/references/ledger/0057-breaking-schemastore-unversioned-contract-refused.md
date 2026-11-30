---
id: "0057"
title: "@effected/schemastore and effected schema: with no drift stated, a contract change to an unversioned or prerelease schema is refused"
kind: breaking
shows: behavioural
applies:
  "@effected/schemastore": ">=0.35.0"
  "@effected/plugin": ">=0.7.0"
  "@effected/cli": ">=0.34.0"
  "@effected/mcp": ">=0.20.0"
  "@effected/engine": ">=0.21.0"
detect: ["defineSchemastore", "defineConfig[(]", "SchemaPipeline\\.(run|runOne)", "contractChanges", "contractBlocked", "SchemaContractChangeError", "ContractChangeTarget", "schema:(build|check)"]
changesets: ["schemastore-drift-rules", "cli-drift-rules", "plugin-drift-rules", "engine-drift-rules", "mcp-drift-rules"]
---

The default `"semantic"` rules hold a contract change to a version bump, and a schema with no pinned version (none, or a prerelease label) has nothing to bump, so the bump is answered as a refusal. The old default treated every schema as unpublished and wrote the change.

- `effected schema build` and `check` now exit `1` (drift under `onDrift: "error"`, `DriftError`, nothing written) for a contract change to such a schema where they used to write it and exit `0`. The line reads `DRIFT contract, refused by its rules`. The MCP tools answer the same as a `drift` verdict.
- `SchemaPipeline.run` under its default guard (`drift: "enforce"`, which was `contractChanges: "block-versioned"`) now fails `SchemaChangeRefusedError` (which was `SchemaContractChangeError`) for such a target, where it used to rewrite it in place; before, the guard refused only a contract change on a pinned version. A `SchemaTarget.make` with no `changes` gets the `"semantic"` rules.

Find every unversioned or prerelease schema (no `versions`, or a `-beta`-style label) in each `schemastore.config.ts` and every `SchemaTarget.make` driven through `SchemaPipeline.run`. If it should keep rewriting in place, add `drift: "open"` to the config entry, or `changes: "open"` to the target. If consumers pin it, give it a pinned label instead. Then run `schema:check` (or the pipeline's tests) and confirm a contract change writes or is refused as you intend.

Check the `RefusedSchemaChange` fields (`change`, `action`, optional `version` and `nextVersion`; the type was `ContractChangeTarget`) against the installed `.d.ts` if code reads the error. Entry 0058 lists the renames.
