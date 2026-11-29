---
id: "0056"
title: "@effected/schemastore and effected schema: per-schema drift rules replace the published flag, and a published key or drift: \"allow\" no longer loads"
kind: breaking
shows: typed
applies:
  "@effected/schemastore": ">=0.35.0"
  "@effected/plugin": ">=0.7.0"
  "@effected/cli": ">=0.34.0"
  "@effected/mcp": ">=0.20.0"
detect: ["published:[[:space:]]*(true|false)", "drift:[[:space:]]*[\"']allow[\"']", "--drift=allow"]
changesets: ["schemastore-drift-rules", "plugin-drift-rules", "cli-drift-rules", "mcp-drift-rules"]
---

A `schemastore.config.ts` schema entry no longer says whether it is published; it states drift rules, what each kind of change may do. `drift` is a preset (`"open"`, `"semantic"`, `"strict"`) or `{ annotations, contract }`, where `annotations` is one action or one per edit (`added`, `changed`, `removed`) and each action is `"write"`, `"bump"` (refuse and suggest the next label) or `"refuse"`. A schema's own `drift` resolves over the config's top-level one, field by field. The default is `"semantic"`: annotations write, a contract change needs a bump.

`defineConfig` / `defineSchemastore` now refuses a `published` key, `true` or `false`, and the renamed `drift: "allow"`. A typed config fails to compile (the field is gone from `SchemaEntryInput` and `"allow"` from `DriftTolerance`); either way `effected schema build` and `check` exit `2` with `ConfigLoadError`, naming the replacement. Migrate every hit:

- `published: false` (or no `published` on a schema that should keep rewriting freely): `drift: "open"`.
- `published: true` under the default policy: delete the key.
- `drift: "allow"` in a config, `--drift=allow` in a script or workflow, `drift: "allow"` in an MCP `schema_check` / `schema_build` call: `"open"` / `--drift=open`.
- To refuse a lost `title` or `description` while still writing a reworded one: `drift: { annotations: { removed: "refuse" } }`.

Also new: `--allow=annotations` / `--allow=contract` (repeatable; the MCP tools' `allow` array) writes every change of that kind for one run, and `--force` is now `--drift=open`. Replace a `--force` used only to let contract changes through with `--allow=contract`. Rewrite prose that tells people to "flip published" (a README, a CLAUDE.md, a plan template) to the `drift` lifecycle: `"open"` while iterating, delete it once the URL is hosted.

Check the option names and the `ChangeRulesInput` shape against the installed `.d.ts`.
