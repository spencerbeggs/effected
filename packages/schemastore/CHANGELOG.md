# @effected/schemastore

## 0.39.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.39.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.39.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

#### `annotateEncodedKey`

- A generated JSON Schema document describes the encoded side of a schema, while `annotateKey` annotates the decoded side. A `description` on a key whose schema has an encoding, such as a `Schema.Class` or `NumberFromString`, was therefore missing from the document. The new `annotateEncodedKey` annotates the encoded side of a struct key or tuple element:

```ts
import { annotateEncodedKey } from "@effected/schemastore";
import { Schema } from "effect";

const Config = Schema.Struct({
  retries: Schema.NumberFromString.pipe(annotateEncodedKey({ description: "How many times to retry" })),
});
```

- Keep `messageMissingKey` on `annotateKey`, which is what decoding reports. [#1816][#1816]

### Documentation

- The documentation of `ResolvedSchema` no longer claims a drift tolerance field that the type does not have [#1831][#1831]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1816]: https://github.com/spencerbeggs/effected/pull/1816

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.38.4

### Bug Fixes

- The cause of a `SchemaConversionError` for a document nested deeper than 256 levels now has a message saying so [#1793][#1793]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

## 0.38.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |

## 0.38.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |

## 0.38.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |

## 0.38.0

### Features

#### `StructWithAdditional`

- `StructWithAdditional(struct, additional)` is a struct whose undeclared keys have a schema of their own: "these keys, plus any other key that holds a table".

```ts
const Level = Schema.Literals(["off", "warn"]);
const Lint = StructWithAdditional(
  Schema.Struct({ broken_links: Schema.optionalKey(Level) }),
  Schema.Record(Schema.String, Level),
);
// { broken_links: "off", recipes: { missing_photo: "warn" } } decodes
// { brokn_links: "off" } fails at ["brokn_links"]
```

- A declared key is judged by its own schema only, and any other key by `additional` only. With `Schema.StructWithRest` and a `Record(String, …)`, the record judges the declared keys too.
- The published document has `properties` and `additionalProperties: <additional>`, so it needs no `allOf` and no pattern that lists every declared key.
- In the TypeScript type, an undeclared key reads as the union of `additional` and every declared key's type, because an index signature covers the declared keys as well. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.37.4

### Documentation

- `HostedSchema.resolvedVersions`' TSDoc says it is the list to count or iterate, and that `versions` is the option as given [#1650][#1650]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.37.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |

## 0.37.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |

## 0.37.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |

## 0.37.0

### Breaking Changes

#### Span names carry the `effected.schemastore` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.schemastore.Module.operation`: `CanonicalJson.serialize` is now `effected.schemastore.CanonicalJson.serialize`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.schemastore.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.0

### Breaking Changes

- A failed atomic read or write now keeps `@effected/files`' typed error as the package's own error `cause`: `ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` carry an `AtomicFileWriteError` (or, for `SectionFileError` on a read, an `AtomicFileReadError`) rather than its unwrapped `PlatformError`. Read the platform reason at `cause.cause.reason` instead of `cause.reason`, and the failed step at `cause.operation`. A parent directory the package creates itself still fails with the bare `PlatformError` as `cause`.
- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |

## 0.35.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |

## 0.35.0

### Breaking Changes

#### Drift rules replace `published`

- A schema now states what each kind of change may do, instead of whether it is published. `SchemaEntryInput.published`, `SchemaTarget.published` and `ResolvedSchema.drift` are removed. `SchemaTarget.changes` holds the resolved `ChangeRules`: one action for each annotation edit (`added`, `changed`, `removed`) and one for a contract change. Each action is `write`, `bump` (refuse and suggest the next label) or `refuse`. A `bump` with no pinned version is a `refuse`, because there is nothing to bump.

- `drift` takes a preset (`"open"`, `"semantic"` or `"strict"`) or the rules spelled out. A schema's rules resolve over the config's own. The default is still `"semantic"`: annotations write and a contract change needs a bump. The old default treated every schema as unpublished and wrote every change. Under the new default, a contract change to an unversioned or prerelease schema is refused.

- `defineConfig` refuses a `published` key, and names `drift` in its message. It also refuses the renamed `drift: "allow"`, and names `"open"`.

- Migration:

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

#### `DriftPolicy` decides over rules

- `DriftPolicy.classify(input, rules)` now takes `{ change, version?, annotationEdits? }` and a `ChangeRules`, not `{ published, change }` and a tolerance name. `DriftTolerance` is a `DriftPreset` or a `ChangeRulesInput`.

#### The library guard reads the same rules

- `SchemaPipeline.run`'s guard (now `drift: "enforce"`, the default) refuses any target whose `changes` rules do not let its change write. Before, it refused only a contract change on a pinned version. Under the default rules, an unversioned or prerelease target with a contract change now fails `SchemaChangeRefusedError`. Give such a target `changes: "open"` to rewrite it in place. `RefusedSchemaChange` gains `change` and `action`, and its `version` and `nextVersion` are now optional.

#### The drift guard, its error and its target are renamed

- The guard now refuses annotation edits as well as contract changes, so the five names that said "contract change" are renamed for drift and refusal. There is no alias:

- The `SchemaPipelineOptions.contractChanges` option is `drift`, and its values are renamed: `"block-versioned"` is `"enforce"` (still the default) and `"allow"` is `"report"`. Write `SchemaPipeline.run(targets, { drift: "report" })` where you passed `{ contractChanges: "allow" }`.

- The `ContractChangePolicy` type is `DriftEnforcement`.

- `PipelineCheckResult.contractBlocked` is `refused`.

- `SchemaContractChangeError` is `SchemaChangeRefusedError`, and its `_tag` is `"SchemaChangeRefusedError"`. Rename the import and every `Effect.catchTag("SchemaContractChangeError", ...)` or `catchTags` key; a handler under the old tag no longer type-checks.

- `ContractChangeTarget` is `RefusedSchemaChange`, the type of each entry in the error's `targets`.

### Features

#### Name each keyword a schema change touches

- `DocumentDiff.changes(existing, next)` lists every keyword-level difference between two schema documents. Each `KeywordChange` gives the JSON pointer (`path`), the `keyword`, its `kind` (`annotation` or `contract`), the `change` (`added`, `removed` or `changed`) and, for a declared non-standard keyword, its `family`. It runs the same walk as `DocumentDiff.classify` and shares its keyword tables, so each entry's `kind` is how `classify` counts that difference. The list is capped (50 entries by default, set with `limit`), `total` counts every difference, and the walk stays linear in the size of the documents. `annotationEdits` lists every kind of annotation edit the walk found, past the cap too. `DocumentDiff.changesOfText(existing, next)` runs the same walk over two documents' JSON text and returns `Option.none()` when either side does not parse.

- `KeywordFamilies.familyOf(key)` returns the declared family of a keyword as an `Option` of `KeywordFamily` (`vscode`, `taplo`, `tombi`, `intellij` or `ai`). `@effected/plugin` re-exports the `KeywordFamily` type.

#### See what `effected schema` replaced

- Each `SchemaReport` in the `--format=json` document and in the `schema_check` / `schema_build` MCP result now has an optional `changes` field. It is present when `change` is `annotations` or `contract` and both documents parse. The human report lists up to ten of those changes under each `written`, `would write` and `DRIFT` line (for example `removed description (annotation) at /properties/name/description`), then a count of the rest. A lost `title` or `description` is therefore named even when the drift policy writes it freely. Exit codes and verdicts are unchanged.

#### One decision for the tool and the library

- `DriftPolicy.decide` returns the action and, for a `bump`, the `nextVersion`. `DriftPolicy.rules` resolves a preset or partial rules over a base. `DriftPolicy.allow` writes every change of the named kinds. `DriftPolicy.presets` holds the three presets, and `DriftPolicy.presetOf` names the preset that a set of rules equals. The tool's drift table and the pipeline's guard both read `decide`.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.5.0 | 0.6.0 |

## 0.34.0

### Features

- `SchemaWriteOptions` accepts `confineTo`, a directory the file `SchemaFile` writes must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `SchemaFileWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`.

- Under `confineTo`, missing parent directories are created with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. The option governs the write only, so a target that needs no rewrite is reported `"unchanged"` without the check running, and `check` ignores it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.4.0 | 0.5.0 |

## 0.33.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.3.0 | 0.4.0 |

## 0.33.1

### Bug Fixes

- A `HostedSchema` built by `@effected/schemastore` now type-checks as an entry's `hosted` in a config built with `defineSchemastore` from `@effected/plugin`. The plugin inlines its own declaration of the class, and the class's two private members made it nominal, so `tsc` rejected the installed copy's value with `Types have separate declarations of a private property 'resolved'` even at the same version. The class now declares no private members. The runtime brand and the tool's version check still reject a value built by a different schemastore version.

## 0.33.0

### Features

#### Lower with the generator of the `effect` copy that built the schema

- `StoreDocumentOptions` and `SchemaPipelineOptions` take a new optional `toJsonSchemaDocument` field. It is the generator `StoreDocument.fromSchema` lowers with, and it defaults to this package's own `Schema.toJsonSchemaDocument`.

- Pass the generator of the `effect` copy that built the schema when that is not the copy schemastore imports. Core recognises a reused schema's annotated copies through state local to the copy that made them, so a foreign copy's generator split one `identifier` into `X`, `X_1` and `X_2` definitions. A caller that shares one `effect` with its schemas never needs the option.

## 0.32.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.31.1

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.31.0

### Features

- `SchemaFile` accepts `links: "follow" | "replace"`, forwarded to `AtomicFile.write`. The default is `"follow"`: a write through a symlink updates its target. `"replace"` replaces the link itself [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.1.0 | 0.2.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.30.0

### Features

- `SchemaFile` writes schema documents atomically through `@effected/files`, so a reader sees the old document or the new one, never a torn one (#1234). A failed write is still a `SchemaFileWriteError` naming the schema file, not the temp.

- The directory holding a schema file needs write permission. [#1237][#1237]

- `SchemastoreVersion` reads the `@effected/schemastore` version stamped on a `defineConfig` result and on `HostedSchema` values, so a tool can tell when a config's values came from a different copy of the package than its own.

- `PipelineCheckResult` and the result of `SchemaFile.check` now report `generated` and `existing` so a caller can show what drifted.

- `ResolvedSchema.hosted` exposes the hosted form of a resolved schema, and `hosted` is recognized by brand across duplicate package copies.

- The `@effected/semver` dependency is now an exact version, so the installed `@effected/schemastore` and `@effected/semver` always agree. [#1233][#1233]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/files | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.29.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.28.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.27.1

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.27.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.26.3

### Maintenance

- Released in lockstep with `@effected/schemastore-cli@0.26.3` (fixed version group).

## 0.26.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |

## 0.26.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |

## 0.26.0

### Breaking Changes

#### `HostedSchema.resolvedCurrent` returns `Option`

- In `@effected/schemastore`, `HostedSchema.resolvedCurrent` returns `Option<SchemaVersion>` instead of the version or `undefined`.

#### Stricter config validation in `@effected/schemastore-cli`

- A config is now validated by one Schema decode that reports every problem. `ConfigLoadError.reason` is a list of `<message> at <path>` clauses joined by ` ;  `. These configs used to load and are now rejected:

- `onDrift` missing, or set to anything other than `error` or `warn`

- a schema `drift` other than `strict`, `semantic` or `allow`

- `catalog` present but `undefined`

- a catalog `fileMatch` element that is not a string

- a non-string value in the optional catalog `versions` record, which the old checker never read

- a `target.schema` that is not a Schema

- The types are unchanged; the CLI's behaviour and error output change. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.25.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.23.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.22.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.21.5

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.21.4

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.21.3

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.21.2

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.21.1

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.21.0

### Maintenance

- Released in lockstep with `@effected/schemastore-cli@0.21.0` (fixed version group).

## 0.20.0

### Breaking Changes

#### The merged catalog blocks on a duplicate entry name

- The merged catalog now refuses two slices that advertise the same catalog `name`, exactly as it already refused a duplicate `url`: `build` and `check` exit `1` with `CatalogMergeError`, and the merged file is left untouched. Two configs in one `catalogDir` that each default to the same key-derived name passed before and now fail. Give one of them a `catalog.name`.

- The `conflicts` entries in the `--format json` report and on `CatalogMergeError` are now discriminated by `kind`:

- `{ kind: "url", url, slices }` for a catalog URL advertised by more than one slice

- `{ kind: "name", name, slices }` for an entry name advertised by more than one slice

- Code that read `conflict.url` unconditionally must narrow on `kind` first.

### Features

#### `catalog.name` — a display name for the catalog entry

- `defineConfig`'s `catalog` block takes an optional `name`, the catalog entry's display name. It defaults to the schema key, so existing configs produce identical output.

- The key still names the file, the `$id` and every catalog URL. Only the entry's displayed name changes, so a versioned `<version>/<name>.json` layout with `appendVersion: false` keeps short file names while the catalog shows a descriptive name such as `reposets.config.toml`.

- `defineConfig` rejects a config in which two cataloged schemas resolve to the same catalog name, whether set by `catalog.name` or defaulted from the key, and the error names both keys. Across configs, the merged catalog enforces the same rule (see Breaking Changes).

- Closes #924. [#926][#926]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#926]: https://github.com/spencerbeggs/effected/pull/926

## 0.19.0

### Features

#### Payload validation against a published document

- `@effected/schemastore` gains the `InstanceValidator` contract — the question `SchemaValidator` does not answer: not "is this document valid JSON Schema", but "does this instance conform to the published document it names in `$schema`". `InstanceFinding` carries the engine's report (a JSON pointer into the instance, the keyword, the message) as values; the error channel stays reserved for a mechanism failure (`InstanceValidatorError`). Like `SchemaValidator`, the package ships the contract and its doubles only (`InstanceValidator.noop`, `InstanceValidator.layerTest`), so no application gains an engine dependency.

- `@effected/schemastore-cli` ships the one real implementation, `AjvInstanceValidator.layer` — the same ajv strict-mode setup `AjvValidator` gates documents with, now shared through one internal `makeAjv`, so a document the `check` gate admits always compiles in the instance engine too and the two verdicts cannot drift.

#### `schemastore validate`

- New CLI command: `schemastore validate <payload.json> [--schema <path|$id>]`. The reference is the `--schema` flag or the payload's own `$schema`, resolved file-first and then against every identity a config schema derives (a target `$id`, a frozen version's `$id`/`url`, the catalog `url`) — so CI validates an action's output against the committed document with no third-party tool and no network fetch. The payload's `$schema` self-reference is the pointer naming the document: it is stripped before validating only when the resolved document does not declare `$schema` as a root property — generated documents set `additionalProperties: false`, which would otherwise reject the very self-reference that names them. A document that does declare `$schema` (the `HostedSchema` pattern, where the source struct carries `$schema: Schema.Literal(OutputSchema.$id)`, so the key is required and const-constrained) validates the payload verbatim and enforces its own constraint on the key. A non-conforming payload exits `1` with pointer-and-keyword findings; `--format json` writes one report document to stdout and moves the human lines to stderr, exactly as `build`/`check` do.

- Closes #857. [#904][#904]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#904]: https://github.com/spencerbeggs/effected/pull/904

## 0.18.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.17.0

### Breaking Changes

- `defineConfig` now requires `name`, and `catalogPath` is removed in favour of `catalogDir`.

- `name` is the simple file base name of this config's catalog slice. A config without one fails with a message explaining what to add.

- Configs that share a `catalogDir` must have `name`s that differ case-insensitively.

- `catalogDir` (default `<outputDir>/catalogs`) replaces `catalogPath`. Each config writes its own slice to `<catalogDir>/<name>.json`.

- `catalogDir` may not equal the merged catalog's path, `outputDir`, or contain any config's output documents, because every `*.json` file in it is read as a slice.

- Migration: add a `name` to each config and rename or remove `catalogPath`.

```ts
export default defineConfig({
  name: "my-tool",
  outputDir: "schemas",
  // catalogDir defaults to "schemas/catalogs"; the merged catalog.json
  // lands at "schemas/catalog.json", the same URL as before
  schemas: {
    // ...
  },
});
```

### Documentation

- README describes the slice-and-merge catalog layout and the new `name` and `catalogDir` options. [#872][#872]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#872]: https://github.com/spencerbeggs/effected/pull/872

## 0.16.1

### Bug Fixes

- `StoreDocument.fromSchema` now collapses a uniform Draft-07 tuple — every `items` element content-equal to the open `additionalItems` rest schema, which is how `Schema.NonEmptyArray` always lowers — to the equivalent `items` + `minItems` shape. The tuple form was valid Draft-07 but ajv's strictTuples rule rejects an open tail by construction, so a schema using `NonEmptyArray` could not be published through `schemastore build` or `schemastore check` at all. The collapsed form carries the same assertions (core's `minItems` is kept exactly as emitted, so optional head elements stay optional) and keeps any declared-family annotation on the uniform elements; documents for every other array shape are unchanged.
- A heterogeneous head with an open rest (`Schema.TupleWithRest` with differing element and rest schemas) keeps the tuple form — what the strict gate should do with that shape is a gate-policy decision, not a lowering one. A closed tuple (pinned by `maxItems`/`minItems` at the tuple length, no `additionalItems`) already passed the gate and is untouched. [#863][#863]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#863]: https://github.com/spencerbeggs/effected/pull/863

## 0.16.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.15.2

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.15.1

### Documentation

- The `StoreDocumentOptions.jsonSchema` API docs now state current behaviour without Effect version history: a published document's objects are closed (`onExcessProperty: "error"`) where core's own default is `"ignore"`, and `{ onExcessProperty: "ignore" }` reopens them. [#821][#821]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821

## 0.15.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.14.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.7.1 | 0.8.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.13.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.13.0

### Maintenance

- Released in lockstep with `@effected/schemastore-cli@0.13.0` (fixed version group).

## 0.12.0

### Breaking Changes

- `StoreDocument.fromSchema` now generates every object with `onExcessProperty: "error"` by default, emitting `additionalProperties: false` throughout. Previously it followed core's open default. A published document that was generated open now reads as a contract change on the next build; pass `jsonSchema: { onExcessProperty: "ignore" }` on that target to keep the prior shape.

- `defineConfig`'s input is now decoded with `Schema.Struct`: an unknown key is rejected by name instead of silently ignored (a typo like `versons` now fails), every issue on an entry is reported at once, and rejection messages read as `defineConfig: schema "<name>" Expected string at ["baseUrl"]` rather than the previous phrasing.

- `SchemaValidator.layer` — the shipped ajv engine — and the `ajv` / `ajv-formats` dependencies have moved to `@effected/schemastore-cli` as `AjvValidator.layer`. This package now ships only the `SchemaValidator` contract and its doubles (`noop`, `makeTest`, `layerTest`), so an application that imports it at runtime (to read a `HostedSchema`, say) no longer installs or bundles an engine; its only runtime dependency is `@effected/semver`. The `schemastore` command composes the engine for you. A program that provided `SchemaValidator.layer` to `SchemaPipeline` itself provides `AjvValidator.layer` from `@effected/schemastore-cli` instead. [#746][#746]

### Features

#### HostedSchema

- New `HostedSchema` derives an application's `$schema` URL and `defineConfig`'s `$id` from one value, so the URL your code emits and the `$id` the CLI writes can never disagree.

```ts
import { HostedSchema } from "@effected/schemastore";

export const OutputSchema = HostedSchema.github({
  repo: "savvy-web/silk-release-action",
  path: "schemas",
  name: "silk-release-action.output",
  versions: ["5.2"],
});

OutputSchema.$id; // the current document's $id
OutputSchema.url; // its catalog URL
```

- Three constructors cover every hosting shape: `HostedSchema.github({ repo, branch?, path?, name, versions?, current?, layout? })`, `HostedSchema.schemastore({ name, versions?, current? })` for documents published to SchemaStore itself, and `HostedSchema.custom({ baseUrl, name, versions?, current?, layout? })` for any other `https://` directory. Each validates the identity and throws a descriptive `Error` when it does not resolve — an unversioned `current`, a duplicate version label, or a `name` that is not a simple file base name.

- `defineConfig`'s schema entries accept an optional `hosted` field carrying one of these values; when set, it owns `baseUrl`, `versions`, `current`, `layout` and `appendVersion` for that entry, and spelling those keys beside `hosted` is rejected.

- `appendVersion` (default `true`, on every constructor and as a hand-spelled entry field) decides whether a versioned file carries SchemaStore's `-<version>` suffix. With `false` the version directory names the file alone — `schemas/6.0/output.json` with `$id` to match — which reads better when the repository already names the tool; it requires the `"versioned"` layout, since under `"flat"` every version would share one file name. `SchemaVersioning.fileName` / `schemaUrl` / `catalogUrls` and `CatalogEntry.assemble` take the same option.

- `SCHEMASTORE_ID_BASE` and `SCHEMASTORE_CATALOG_BASE` now live in this module (still re-exported from the package root, so no import changes).

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#746]: https://github.com/spencerbeggs/effected/pull/746

## 0.11.0

### Breaking Changes

#### `defineConfig` schemas are now keyed, and every URL is derived

- `SchemastoreConfigInput.schemas` is now a record keyed by file base name instead of an array — the key IS the schema's `name`, and every derived path and URL (`$id`, the write path, the catalog `url`) comes from that name plus `outputDir`, `baseUrl` and `layout`. Nothing is spelled out by hand anymore, so a document's identity can never disagree with where it's written.

```ts
import { defineConfig } from "@effected/schemastore";

export default defineConfig({
  outputDir: "schemas",
  schemas: {
    "my-schema": {
      schema: MySchema,
      baseUrl: "schemastore",
      catalog: {
        description: "My schema",
        fileMatch: ["my-schema.json"],
      },
    },
  },
});
```

- `baseUrl: "schemastore"` expands to `json.schemastore.org` for `$id` and `www.schemastore.org` for the catalog `url`, and forces the flat layout. Any other `baseUrl` must be an `https://` URL, used as one base for both, defaulting to the `"versioned"` layout (`schemas/<version>/<name>-<version>.json`).

- Versioning moves from a separate `CatalogConfig`/`CatalogTarget` shape onto each schema entry: `versions` lists every label a schema advertises, and `current` (default: the newest) is the one generated now — every other label becomes a frozen file the CLI verifies but never regenerates. `CatalogConfig` and `CatalogTarget` are removed; a catalog entry is now declared per schema via `catalog: { description, fileMatch }` and assembled from the same derived identity.

- Top-level `drift`/`onDrift` defaults live on the config, with a per-entry `drift` override; both flow to the CLI's drift table unchanged in meaning.

- New exports support this: `SCHEMASTORE_ID_BASE`, `SCHEMASTORE_CATALOG_BASE`, `CatalogInput`, `SchemaEntryInput`, `FrozenVersion`, `ResolvedSchema`, and `SchemaLayout`. `SchemaVersioning.fileName`/`schemaUrl`/`catalogUrls` and `CatalogEntry.assemble` accept the new `layout` and `current` parameters (existing calls are unaffected — both default to the previous behavior).

- There is no migration shim: every repository consuming this package's previous config shape must rewrite its `schemastore.config.ts` to the keyed form above. [#740][#740]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#740]: https://github.com/spencerbeggs/effected/pull/740

## 0.10.0

### Features

- `StoreDocument.fromSchema` accepts a `rootAnnotations` option (also forwarded through `SchemaTarget`'s builders): annotations merged onto the emitted document's root after assembly, for a generator-side annotation loss the source schema cannot express.

```ts
StoreDocument.fromSchema(schema, {
	$id: "https://example.com/foo.json",
	rootAnnotations: { title: "Foo", description: "…" },
});
```

- Admitted keys are the standard JSON Schema annotation keywords (`title`, `description`, `$comment`, `default`, `examples`, `readOnly`, `writeOnly`, `contentMediaType`, `contentEncoding`) plus the declared keyword families — any other key fails the build with `UndeclaredAnnotationKeyError`, checked up front before anything is generated. When the assembled root is a bare local `$ref` (the shape a `Schema.Class` root produces), the annotations are merged onto the `$defs` entry it names instead, since Draft-07 validators ignore `$ref` siblings. When that entry is shared with other references (a recursive class, for instance), the root is instead rewritten to `{ ...annotations, allOf: [{ $ref }] }` so the document is annotated without every occurrence of the type inheriting its title.

- `CanonicalJson.equals(left, right)` is now exported: content equality under the serializer's own semantics (object key order ignored, array order preserved, total against cyclic or hostile-depth input). It is the same comparison `DocumentDiff`'s leaf checks and a catalog write-if-changed decision already make, exposed for a consumer that writes its own JSON artifact and wants to decide "unchanged" by the same rule.

### Bug Fixes

- `defineConfig` throws a clear "invalid catalog: expected an array of catalog entries" error when a config's `catalog` field is not an array, instead of failing later with an opaque `.map is not a function` — and its per-entry error label no longer stringifies a non-object entry as `"undefined"`. [#730][#730]
- `DocumentLint.checkRef` decodes local `$ref` pointers the way ajv does — split on `/`, then percent-decode and pointer-unescape each token — so a percent-encoded pointer (core emits `encodeURI(escapeToken(name))`, e.g. `#/$defs/My%20Foo~1BarEncoded` for the class identifier `My Foo/BarEncoded`) resolves against the literal `$defs` key instead of linting as `UnresolvedRef`. Pointer-escaped (`~1`/`~0`) names and subpath refs resolve exactly as before, and a `$ref` that is not a well-formed URI fragment (a raw space, non-ASCII, `#`) resolves as the engine resolves it; only malformed percent-encoding, which ajv also refuses, warns. A `#/definitions/...` pointer stays a warning.

### Other

- The duplicate pointer-segment escapers in `DocumentLint` and `CanonicalJson` are folded onto `JsonPointer.escapeToken` (identical semantics; lint/error `path` strings unchanged). [#734][#734]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#730]: https://github.com/spencerbeggs/effected/pull/730

[#734]: https://github.com/spencerbeggs/effected/pull/734

## 0.9.1

### Maintenance

- Version-only release to keep workspace versions consistent; no changes to this package.

## 0.9.0

### Breaking Changes

- `SchemaTarget.published` is a **required** field on the public `SchemaTarget` interface. Every target built through `SchemaTarget.make` already carries it, but code that constructs a `SchemaTarget` object literal (rather than via `make`) must now add `published: false` (or `true`) to typecheck.

- `SchemaVersioning.next(version, "contract")` now suggests a **minor** bump instead of a major one, preserving the label's component count (`1` → `2`, `1.2` → `1.3`, `1.2.0` → `1.3.0`). `DocumentDiff` cannot tell an added optional property from a removed required one, so the suggestion's job is to be strictly greater and conspicuous; bump major by hand when you know a change is breaking. Callers that asserted on the old major suggestion need to update their expectations. [#721][#721]

### Features

#### Widened version grammar

- `SchemaVersion` now accepts `major`, `major.minor` and `major.minor.patch` labels (optional prerelease; `+build` metadata is still rejected). Each label round-trips verbatim into its file name and URL, and missing components read as `0` for ordering, so `1`, `1.0` and `1.0.0` compare equal. `SchemaTarget.make` also accepts a plain string `version` and parses it, so a config file no longer needs `SchemaVersioning.parseResult` to build a versioned target.

#### `SchemaTarget.published`

- A new `published` flag on every target marks whether anyone depends on its label yet. `SchemaTarget.make` accepts it as an optional input and fills it in (default `false`). It is the lifecycle switch the drift policy reads; the pipeline's own `contractChanges: "block-versioned"` guard is unchanged.

#### `DriftPolicy`

- A pure classifier over a target's `published` flag and `WriteChange`: `classify({ published, change }, policy)` answers `"write"` or `"drift"` under `"semantic"` (a contract change is drift), `"strict"` (annotation changes too) or `"allow"` (nothing is held). `DriftPolicy.defaults` is `{ policy: "semantic", onDrift: "error" }`.

#### `defineConfig`

- The `schemastore.config.ts` contract for the new `@effected/schemastore-cli` companion. It validates the schema targets, decodes the `catalog` and `drift` blocks, derives each catalog entry's `versions` map from every versioned schema of its name through `CatalogEntry.assemble`, rejects two spellings of one version under one name, rejects an output `path` declared twice across schemas and catalog entries (compared after a lexical normalisation of `./`, `..` and trailing slashes; the CLI's loader re-checks on the resolved absolute paths), and brands the result so `isSchemastoreConfig` recognises a loaded module's default export.

#### `CatalogEntry.assemble` duplicate-version guard

- `CatalogEntry.assemble` now throws an `Error` naming both spellings when two `versions` labels compare equal under `SchemaVersioning.Order` (`1.2` and `1.2.0`): each would otherwise mint its own `versions` key and URL for one document. `defineConfig` already refused this; the library entry point now does too.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#721]: https://github.com/spencerbeggs/effected/pull/721

## 0.8.0

### Features

- `SchemaTarget` gained an optional `jsonSchema` field, forwarded through `SchemaPipeline.run` and `SchemaPipeline.check` to `StoreDocument.fromSchema`. It carries `Schema.ToJsonSchemaOptions` per target, so a document's generation contract is self-describing regardless of core's own default.

- This closes a regression: since `effect` 4.0.0-rc.113, `Schema.toJsonSchemaDocument` emits open objects by default. A previously published closed-object document could no longer be regenerated unchanged — every struct flipped `additionalProperties: false` to `true`, which the pipeline classified as a contract change and refused to rewrite a pinned version in place.

```ts
const target = SchemaTarget.make({
	schema: MySchema,
	$id: "https://example.com/schemas/my-schema.json",
	path: "schemas/my-schema.json",
	jsonSchema: { onExcessProperty: "error" },
});
```

- Passing `onExcessProperty: "error"` on the target reproduces the closed document deterministically. [#690][#690]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#690]: https://github.com/spencerbeggs/effected/pull/690

## 0.7.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.6.0 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.6.1

### Bug Fixes

- `SchemaValidator.layer` now registers the standard `ajv-formats` vocabulary (`date-time`, `date`, `time`, `duration`, `uri`, `uri-reference`, `uri-template`, `url`, `email`, `hostname`, `ipv4`, `ipv6`, `regex`, `uuid`, `json-pointer`, `relative-json-pointer`, and more) on every per-call ajv instance. Previously ajv knew no formats, so under the package's default `strict: true` gate any document using `format` was rejected as an unknown format — a consumer could not express "this string is an ISO-8601 instant" and had to fall back to a `pattern` plus a runtime filter the document itself could not carry. Closes effected#657.
- `ajv-formats@^3.0.1` is now a direct dependency.
- An unknown format string is still a strict-mode rejection — registering the standard set is not a license for arbitrary format names.
- The plugin is applied with `keywords: false`, so its `formatMaximum` / `formatMinimum` (and exclusive) keywords are not registered — `DocumentLint` still answers those as unknown keywords, keeping the engine verdict and the lint verdict from drifting apart.
- No behavior change for documents that never use `format`; meta-schema (`validateSchema`) verdicts are unaffected. [#678][#678]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#678]: https://github.com/spencerbeggs/effected/pull/678

## 0.6.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.5.1 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.0

### Breaking Changes

- `run` and `runOne` gained `SchemaContractChangeError` in their error union; an exhaustive `catchTags` over that channel must handle it.
- A target carrying a pinned `version` whose contract changed is now refused by default where it was previously rewritten in place. Pass `contractChanges: "allow"` to restore the old behaviour.
- `PipelineCheckResult` gained the required field `contractBlocked`; code constructing that shape by hand must supply it. [#607][#607]

### Features

#### `SchemaPipeline.run` gates contract changes before writing

- `SchemaPipeline.run` is now two-phase: it builds, lints, validates and gates every target first, and writes only when every target passes. A gate failure on any target leaves every other target unwritten, where previously targets ahead of the failing one were already on disk.

- A new `contractChanges` option on `SchemaPipelineOptions` decides what happens when a document's validation contract changes:

- `"block-versioned"` (the default) — a target whose `version` is a pinned label (not a prerelease) is a published, URL-pinned document; a `"contract"` change fails with the new `SchemaContractChangeError` before any write. Unversioned and prerelease targets are rewritten in place as before.

- `"allow"` — classify and report only, never refuse. This is also the repair path for a published file whose text no longer parses, which `SchemaFile` classifies as a contract change.

- `SchemaContractChangeError` is total over the targets and carries one `ContractChangeTarget` per refused document (`$id`, `path`, `version`, `nextVersion`), so its message names the label to bump to. `PipelineCheckResult` gains `contractBlocked`, computed by the same predicate `run` uses, so a drift test can print the right remedy for a target the generator would refuse.

#### `SchemaVersioning.isPinned` and `SchemaVersioning.next`

- `isPinned(version)` answers whether a label is a non-prerelease, and is the one predicate shared by the pipeline's contract guard and the bump. `next(current, change)` answers the label a change warrants: a contract change bumps MAJOR (MINOR on the 0.x line), a prerelease is left alone, and every other change returns `current`.

#### The `x-ai-` machine-annotation family

- `KeywordFamilies` declares a house `x-ai-` prefix beside the upstream language-server families, so an `x-ai-hint` annotation on an Effect Schema field survives the Draft-07 lowering, passes the ajv strict-mode gate, and classifies as an annotation change in `DocumentDiff`. The family is a namespace, not a vocabulary: `x-ai-hint` (a string) is the one recommended key, values must be JSON, a value must not carry an `$id` at any depth, and key names must stay within ajv's keyword grammar.

### Bug Fixes

- A declared keyword whose name ajv cannot register now surfaces as a root-pathed validation finding instead of a `SchemaValidatorError`, so `SchemaPipeline.check` stays total over its targets.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.5.0 | 0.5.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#607]: https://github.com/spencerbeggs/effected/pull/607

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.4.0 | 0.5.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.0

### Bug Fixes

- `StoreDocument` assembly now correctly names an encoded-side `$defs` entry with an `Encoded` suffix (e.g. `PersonEncoded`) when the encoded AST has no identifier of its own, matching upstream's updated encoded-schema naming in `4.0.0-beta.107`. Consumers that pinned generated `$defs` keys by name should re-check them after upgrading. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.2 | 0.4.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.2.1

### Documentation

- The README quick-start now composes one named layer and provides it once at the boundary, rather than stacking two `Effect.provide` calls at the call site. Both run correctly for this package — `SchemaFile` holds no state — but the stacked form is how a layer ends up built more than once, and the example is what consumers copy. The named const is also reusable, so a drift test and the generator providing the same value cannot disagree about what the layer contains. [#268][#268]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/semver | dependency | updated | 0.3.1 | 0.3.2 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#268]: https://github.com/spencerbeggs/effected/pull/268

## 0.2.0

### Breaking Changes

- ### `SchemaFile.write` now answers a result object
  `write` previously answered `"written" | "unchanged"`. It now answers `{ outcome, change }`, so it can report what the difference *meant* alongside what it did to the file.
  ```ts
  // Before
  const outcome = yield* files.write(path, document);
  if (outcome === "written") { /* … */ }

  // After
  const { outcome, change } = yield* files.write(path, document);
  if (outcome === "written") { /* … */ }
  if (change === "contract") { /* a new schema version is warranted */ }
  ```
  ### Version labels are now full three-component SemVer
  `SchemaVersion` required `major[.minor[.patch]][-prerelease]`; it now requires all three components, validated by `@effected/semver` itself. `1.2` and `1` are rejected — pass `1.2.0` and `1.0.0`.

  The file-name convention is unchanged and still SchemaStore's own `<name>-<version>.json`. Only the label grammar narrows, so that a version can be split back out of a file name or URL unambiguously — the operation a consumer of these artifacts actually performs. Build metadata (`+build`) remains rejected: SemVer precedence ignores it, so two labels differing only in build would compare equal and both claim to be the latest.

  Two hazards retire with the old grammar: `Order` no longer pads labels before parsing (the brand's check and the ordering parse are now the same call), and a `versions` map's ascending order now survives serialization, since no SemVer label is array-index-like the way a bare-major `"2"` was.
  ### `SchemaTarget.name` is now optional
  `name` is only read by catalog naming, so a target that merely emits a file no longer has to invent one that duplicates its path's basename. It remains **required when `version` is present**, since versioned naming is `name-<version>.json` — now enforced by an overload pair, so a versioned target without a name is a compile error rather than a runtime throw. An empty string still throws.

### Features

- ### Write-if-changed now compares content, not bytes
  `SchemaFile.write` compares the parsed document rather than the exact text, so a repo whose formatter also owns the emitted file no longer churns. Previously, a pre-commit hook that reflowed the JSON meant every run found the bytes different and rewrote the file — forever — making `"unchanged"` unreachable and failing CI drift checks on documents whose content never changed. No formatter exclusion is needed.

  Pass `compare: "bytes"` to opt back into byte-exactness when the emitted text is itself the artifact.
  ### `SchemaFile.check` — drift checking without writing
  The non-writing half of the pair: the same comparison `write` makes, against the filesystem, without touching it. This is what a CI drift job wants, since it must not regenerate.
  ```ts
  const { wouldWrite, change } = yield* files.check("schemas/config.schema.json", document);
  ```
  `change` classifies the content and is immune to a formatter having reflowed the file; `wouldWrite` honors `compare`, so it agrees with the writer under either mode. `outcome` and `wouldWrite` are always the authoritative answer to "was the file touched" — under `compare: "bytes"` a `change` of `"none"` still writes.
  ### `SchemaPipeline` — the emit loop, shipped
  Generate, lint, validate, gate, write — over a `SchemaTarget` manifest, as a plain function requiring `SchemaFile` and `SchemaValidator` rather than another service to wire.
  ```ts
  const results = yield* SchemaPipeline.run(targets);
  const drift = yield* SchemaPipeline.check(targets); // same walk, no writes
  ```
  `runOne` / `checkOne` take a single target. `run` enforces — it fails with `SchemaGateError` and stops, so a gated document is never written. `check` reports — it is total over the targets and carries `blocked` per target, so a repo with several broken documents learns about all of them in one run.

  Both gates' findings normalize into one `PipelineFinding` shape (with a `label` for rendering) so a single predicate judges them. Gating is policy, not mechanism: `blocking` defaults to `severity === "warning"` and is overridable, so disagreeing with the default costs a predicate rather than a re-implementation of the loop. Findings come back as values and are never logged. A blocking finding fails with `SchemaGateError` and stops the run, so a gated document is never written.
  ### `DocumentDiff` — is this change breaking, or just wording?
  Classifies two emitted documents as `"none"`, `"annotations"` or `"contract"`. A change confined to documentation keywords replaces its predecessor transparently for every consumer, while a change to any assertion keyword means a document valid yesterday may be invalid today — the signal for whether a new `SchemaVersioning` version is warranted.
  ```ts
  DocumentDiff.classify(before, after); // => "annotations"
  DocumentDiff.isClean(change); // the clean case, without spelling "none"
  ```
  Key order is never a difference (a formatter may sort); array order is. `default`, `examples`, `readOnly` and `writeOnly` count as contract rather than documentation, because consumers act on them.
  ### `SchemaValidator` ships closed over ajv
  `SchemaValidator.layer` is now a real implementation — provide it and validation works, with no adapter to write. ajv is a direct dependency: this package is build-time tooling, and ajv strict mode *is* SchemaStore's own gate, so keeping the engine behind a contract every consumer re-implemented identically bought nothing.

  Meta-schema failures keep ajv's structured `instancePath` and `keyword` instead of collapsing into one root-pathed finding, and the declared language-server keyword families are registered before compiling, so ajv no longer rejects what `DocumentLint` deliberately allows.

  The service stays an interface: `noop` switches validation off, `makeTest` / `layerTest` remain the doubles, and another engine can still be substituted.
  ### `StoreDocument.draft07`
  Builds a document from `{ $id, root, defs? }`, filling `$schema` with the meta-schema constant — so hand-built values no longer import `DRAFT_07_META_SCHEMA` just to repeat what the package already knows.

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | ajv | dependency | added | — | ^8.20.0 | [#263][#263] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#263]: https://github.com/spencerbeggs/effected/pull/263

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.0 | 0.3.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.1

### Documentation

- Added the package README, which ships in the published artifact.
- Corrected the package-documentation usage example so the lint advisory it
  describes actually fires against the shown output — the prior example's
  schema had no `description` at all, so the advisory it was meant to
  demonstrate never triggered. [#219][#219]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#219]: https://github.com/spencerbeggs/effected/pull/219

## 0.1.0

### Features

- ### Initial release
  `@effected/schemastore` builds, versions, validates and lints SchemaStore-shaped Draft-07 JSON Schema documents from Effect Schema sources.
  ```ts
  import { CatalogEntry, DocumentLint, StoreDocument } from "@effected/schemastore";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ name: Schema.String });

  const program = Effect.gen(function* () {
    const document = yield* StoreDocument.fromSchema(Config, {
      $id: "https://example.com/config.schema.json",
    });
    const findings = DocumentLint.lint(document);
    const text = yield* Effect.fromResult(document.serializeResult());
    return [findings.length, text.endsWith("\n")] as const;
  });
  ```
  It sits on top of core's own `Schema.toJsonSchemaDocument` + Draft-07 lowering and owns what core does not:
  - **`StoreDocument`** — assembles the SchemaStore publication shape (`$schema` + `$id` + root + `$defs`) and re-grafts the non-standard editor keyword families (the vscode five, plus `x-taplo`, `x-tombi-` and `x-intellij-` prefixes) that the Draft-07 lowering otherwise drops.
  - **`CatalogEntry`** — the `catalog.json` entry vocabulary, supporting both versioned and unversioned catalog modes, with fileMatch hygiene lints.
  - **`SchemaVersioning`** — a branded `SchemaVersion` with numeric (not lexical) ordering, so `1.10` sorts after `1.9`.
  - **`DocumentLint`** — a total structural lint (unresolved refs, unknown keywords, missing description URLs, excessive nesting) that never fails, only reports findings.
  - **`SchemaFile`** — write-if-changed file IO over `FileSystem`/`Path`, answering `"written" | "unchanged"` as a value.
  - **`SchemaValidator`** — a contract seam for real-engine validation (ajv or similar) that the consumer closes at the edge; this package ships no validation engine itself.
  - **`CanonicalJson`** — deterministic serialization (insertion-order keys, single trailing newline) with typed failures instead of `JSON.stringify`'s silent drops of `undefined`/`NaN`/non-plain values. [#215][#215]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.2.1 | 0.3.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#215]: https://github.com/spencerbeggs/effected/pull/215
