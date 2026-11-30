---
"@effected/plugin": minor
---

## Breaking Changes

### A config states drift rules, not `published`

The carrier's `defineSchemastore` and the `effected schema` commands follow `@effected/schemastore`'s drift rules. A `published` key now fails to load, with a message naming `drift`. `--drift` takes `open`, `semantic` or `strict`. Replace `published: false` with `drift: "open"`, delete `published: true`, and write `drift: "allow"` as `drift: "open"`.

## Features

The root re-exports `ChangeRules`, `DriftPreset`, `ChangeAction`, `ChangeDecision`, `ChangeRulesInput` and `AnnotationEdit` for writing rules in a config. The new `--allow` flag and `allow` MCP parameter write one kind of change for one run.
