---
id: "0058"
title: "@effected/schemastore: DriftPolicy decides over ChangeRules, SchemaTarget.published and ResolvedSchema.drift are removed, and the pipeline's contract-change guard, error and target are renamed for drift"
kind: breaking
shows: typed
applies:
  "@effected/schemastore": ">=0.35.0"
  "@effected/plugin": ">=0.7.0"
detect: ["DriftPolicy\\.classify", "\\.published", "ResolvedSchema", "DriftTolerance", "SchemaContractChangeError", "ContractChangeTarget", "ContractChangePolicy", "contractChanges", "contractBlocked"]
changesets: ["schemastore-drift-rules", "plugin-drift-rules"]
---

The library API behind the drift rules changed shape.

- `DriftPolicy.classify(input, rules)` takes `{ change, version?, annotationEdits? }` and a `ChangeRules`, not `{ published, change }` and a tolerance name. Resolve rules with `DriftPolicy.rules(tolerance?, base?)` (a preset or partial rules over a base, default `"semantic"`). Prefer `DriftPolicy.decide`, which answers `{ action, nextVersion? }`; `classify` answers `"write"` or `"drift"` from it. `DriftPolicy.presets`, `presetOf` and `allow` are new.
- `SchemaTarget.published` is removed; `SchemaTarget.changes` holds the resolved `ChangeRules`, and `SchemaTarget.make` takes `changes?: DriftTolerance` in place of `published?`. A hand-built `SchemaTarget` object literal must carry `changes`.
- `ResolvedSchema.drift` is removed; read `resolved.target.changes`.
- `DriftTolerance` is a `DriftPreset` (`"open" | "semantic" | "strict"`) or a `ChangeRulesInput`; `"allow"` is gone.
- The pipeline's guard now refuses annotation edits as well as contract changes, so its names are renamed for drift, with no alias:
  - the `SchemaPipelineOptions.contractChanges` option is `drift`, with `"block-versioned"` now `"enforce"` (the default) and `"allow"` now `"report"`;
  - the `ContractChangePolicy` type is `DriftEnforcement`;
  - `PipelineCheckResult.contractBlocked` is `refused`;
  - `SchemaContractChangeError` is `SchemaChangeRefusedError`, and its `_tag` is `"SchemaChangeRefusedError"`: rename every `Effect.catchTag` call and `catchTags` key that names the old tag;
  - `ContractChangeTarget` is `RefusedSchemaChange`.
- `RefusedSchemaChange` (the old `ContractChangeTarget`) gains `change` (`"annotations" | "contract"`) and `action` (`"bump" | "refuse"`), and its `version` and `nextVersion` are now optional: `nextVersion` is present exactly when `action` is `"bump"`. Code that read `target.nextVersion` unconditionally must handle its absence.

`@effected/plugin` re-exports `ChangeRules` and the types `DriftPreset`, `ChangeAction`, `ChangeDecision`, `ChangeRulesInput` and `AnnotationEdit` for config authors. Check each signature against the installed `.d.ts`.
