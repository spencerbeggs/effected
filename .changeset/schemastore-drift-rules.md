---
"@effected/schemastore": minor
---

## Breaking Changes

### Drift rules replace `published`

A schema now states what each kind of change may do, instead of whether it is published. `SchemaEntryInput.published`, `SchemaTarget.published` and `ResolvedSchema.drift` are removed. `SchemaTarget.changes` holds the resolved `ChangeRules`: one action for each annotation edit (`added`, `changed`, `removed`) and one for a contract change. Each action is `write`, `bump` (refuse and suggest the next label) or `refuse`. A `bump` with no pinned version is a `refuse`, because there is nothing to bump.

`drift` takes a preset (`"open"`, `"semantic"` or `"strict"`) or the rules spelled out. A schema's rules resolve over the config's own. The default is still `"semantic"`: annotations write and a contract change needs a bump. The old default treated every schema as unpublished and wrote every change. Under the new default, a contract change to an unversioned or prerelease schema is refused.

`defineConfig` refuses a `published` key, and names `drift` in its message. It also refuses the renamed `drift: "allow"`, and names `"open"`.

Migration:

- `published: false`, or no `published` key on a schema that should keep rewriting freely: `drift: "open"`.
- `published: true` with the default policy: delete the key, because `"semantic"` is the default.
- `drift: "allow"`: `drift: "open"`.
- To refuse a lost `title` or `description` but write a reworded one: `drift: { annotations: { removed: "refuse" } }`.

```ts
import { defineConfig } from "@effected/schemastore";
import { Schema } from "effect";

export default defineConfig({
  name: "tool",
  outputDir: "schemas",
  baseUrl: "https://example.com/schemas",
  schemas: {
    config: {
      schema: Schema.Struct({ name: Schema.String }),
      versions: ["1.0"],
      drift: { annotations: { removed: "refuse" } },
    },
  },
});
```

### `DriftPolicy` decides over rules

`DriftPolicy.classify(input, rules)` now takes `{ change, version?, annotationEdits? }` and a `ChangeRules`, not `{ published, change }` and a tolerance name. `DriftTolerance` is a `DriftPreset` or a `ChangeRulesInput`.

### The library guard reads the same rules

`SchemaPipeline.run`'s guard (now `drift: "enforce"`, the default) refuses any target whose `changes` rules do not let its change write. Before, it refused only a contract change on a pinned version. Under the default rules, an unversioned or prerelease target with a contract change now fails `SchemaChangeRefusedError`. Give such a target `changes: "open"` to rewrite it in place. `RefusedSchemaChange` gains `change` and `action`, and its `version` and `nextVersion` are now optional.

### The drift guard, its error and its target are renamed

The guard now refuses annotation edits as well as contract changes, so the five names that said "contract change" are renamed for drift and refusal. There is no alias:

- The `SchemaPipelineOptions.contractChanges` option is `drift`, and its values are renamed: `"block-versioned"` is `"enforce"` (still the default) and `"allow"` is `"report"`. Write `SchemaPipeline.run(targets, { drift: "report" })` where you passed `{ contractChanges: "allow" }`.
- The `ContractChangePolicy` type is `DriftEnforcement`.
- `PipelineCheckResult.contractBlocked` is `refused`.
- `SchemaContractChangeError` is `SchemaChangeRefusedError`, and its `_tag` is `"SchemaChangeRefusedError"`. Rename the import and every `Effect.catchTag("SchemaContractChangeError", ...)` or `catchTags` key; a handler under the old tag no longer type-checks.
- `ContractChangeTarget` is `RefusedSchemaChange`, the type of each entry in the error's `targets`.

## Features

### One decision for the tool and the library

`DriftPolicy.decide` returns the action and, for a `bump`, the `nextVersion`. `DriftPolicy.rules` resolves a preset or partial rules over a base. `DriftPolicy.allow` writes every change of the named kinds. `DriftPolicy.presets` holds the three presets, and `DriftPolicy.presetOf` names the preset that a set of rules equals. The tool's drift table and the pipeline's guard both read `decide`.
