---
id: "0262"
title: "schemastore: one namespace per module, so defineConfig is SchemastoreConfig.defineConfig, yield* SchemaFile is yield* SchemaFile.SchemaFile, and CatalogEntry.assemble is CatalogEntry.make"
kind: breaking
shows: typed
applies:
  "@effected/schemastore": ">=0.40.0"
detect: ["(import|export).*[^A-Za-z0-9_](AnnotationEdit|CanonicalJsonError|CanonicalJsonOptions|CatalogInput|CatalogLintFinding|CatalogUrls|ChangeAction|ChangeDecision|ChangeRules|ChangeRulesInput|CheckResult|CustomHostedSchemaInput|DRAFT_07_META_SCHEMA|DocumentLintFinding|DriftEnforcement|DriftOptions|DriftPreset|DriftTolerance|DriftVerdict|FileNameOptions|FrozenVersion|GitHubHostedSchemaInput|HostedSchemaVersionsInput|InstanceFinding|InstanceValidatorError|InstanceValidatorOptions|InstanceValidatorShape|InvalidSchemaVersionError|JsonDepthExceededError|KeywordChange|KeywordChanges|KeywordFamily|NonJsonValueError|OnDrift|PipelineCheckResult|PipelineFinding|PipelineResult|RefusedSchemaChange|ResolvedSchema|SCHEMASTORE_CATALOG_BASE|SCHEMASTORE_ID_BASE|SchemaChange|SchemaChangeRefusedError|SchemaConversionError|SchemaEntryInput|SchemaFileNotFoundError|SchemaFileReadError|SchemaFileShape|SchemaFileWriteError|SchemaGateError|SchemaLayout|SchemaPipelineOptions|SchemaValidatorError|SchemaValidatorOptions|SchemaValidatorShape|SchemaVersion|SchemaWriteOptions|SchemastoreConfigInput|StoreDocumentOptions|UndeclaredAnnotationKeyError|ValidationFinding|WithAdditional|WriteChange|WriteOutcome|WriteResult|annotateEncodedKey|defineConfig|isSchemastoreConfig)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/schemastore[\"']", "^[[:space:]]*(type[[:space:]]+)?(AnnotationEdit|CanonicalJsonError|CanonicalJsonOptions|CatalogInput|CatalogLintFinding|CatalogUrls|ChangeAction|ChangeDecision|ChangeRules|ChangeRulesInput|CheckResult|CustomHostedSchemaInput|DRAFT_07_META_SCHEMA|DocumentLintFinding|DriftEnforcement|DriftOptions|DriftPreset|DriftTolerance|DriftVerdict|FileNameOptions|FrozenVersion|GitHubHostedSchemaInput|HostedSchemaVersionsInput|InstanceFinding|InstanceValidatorError|InstanceValidatorOptions|InstanceValidatorShape|InvalidSchemaVersionError|JsonDepthExceededError|KeywordChange|KeywordChanges|KeywordFamily|NonJsonValueError|OnDrift|PipelineCheckResult|PipelineFinding|PipelineResult|RefusedSchemaChange|ResolvedSchema|SCHEMASTORE_CATALOG_BASE|SCHEMASTORE_ID_BASE|SchemaChange|SchemaChangeRefusedError|SchemaConversionError|SchemaEntryInput|SchemaFileNotFoundError|SchemaFileReadError|SchemaFileShape|SchemaFileWriteError|SchemaGateError|SchemaLayout|SchemaPipelineOptions|SchemaValidatorError|SchemaValidatorOptions|SchemaValidatorShape|SchemaVersion|SchemaWriteOptions|SchemastoreConfigInput|StoreDocumentOptions|UndeclaredAnnotationKeyError|ValidationFinding|WithAdditional|WriteChange|WriteOutcome|WriteResult|annotateEncodedKey|defineConfig|isSchemastoreConfig)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_.\"'])(annotateEncodedKey|CanonicalJsonOptions|DocumentLintFinding|SchemaFileShape|SchemaPipelineOptions|SchemaValidatorOptions|SchemaValidatorShape|SchemaWriteOptions|StoreDocumentOptions)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])((SchemaValidator|InstanceValidator)[.]noop|CatalogEntry[.](assemble|fields)|SchemastoreVersion[.]of|StructWithAdditional[(])", "(yield[*][[:space:]]*|[(|<:&=][[:space:]]*|,[[:space:]]*)(SchemaFile|SchemaValidator|InstanceValidator|HostedSchema|CatalogEntry|StoreDocument|SchemaTarget|SchemastoreConfig)[[:space:]]*([);>|&=]|$)", "[(<][[:space:]]*(SchemaFile|SchemaValidator|InstanceValidator|HostedSchema|CatalogEntry|StoreDocument|SchemaTarget|SchemastoreConfig)[[:space:]]*,", "spyOn[(][[:space:]]*(CanonicalJson|DocumentDiff|DocumentLint|DriftPolicy|HostedSchema|CatalogEntry|KeywordFamilies|SchemaFile|SchemaPipeline|SchemastoreVersion|SchemaTarget|SchemaValidator|InstanceValidator|SchemaVersioning|StoreDocument)[^A-Za-z0-9_]", "import[(][[:space:]]*[\"']@effected/schemastore[\"']"]
exclude: ["*.md"]
---

- `@effected/schemastore` exports eighteen namespaces, one per module, from the root and from the subpaths of the same names: `CanonicalJson`, `CatalogEntry`, `DocumentDiff`, `DocumentLint`, `DriftPolicy`, `EncodedKey`, `HostedSchema`, `InstanceValidator`, `KeywordFamilies`, `SchemaFile`, `SchemaPipeline`, `SchemastoreConfig`, `SchemastoreVersion`, `SchemaTarget`, `SchemaValidator`, `SchemaVersioning`, `StoreDocument` and `StructWithAdditional`. Check the names against the installed `.d.ts`.
- **`@effected/plugin` and `@effected/plugin/testing/schema` keep every flat name.** A `schemastore.config.ts` that imports `defineSchemastore`, `HostedSchema`, `SchemaTarget` or `CatalogEntry` from there needs no change, `CatalogEntry.assemble`, `SchemastoreVersion.of` and `InstanceValidator.noop` included. Only an import from `@effected/schemastore` changes.
- The documents, their `$id`s and file names, the drift decisions, the findings, the error classes with their messages and `_tag`s, the service keys and the span names are unchanged, so no published document changes.
- `HostedSchema.github(...)`, `SchemaTarget.make(...)`, `SchemaPipeline.run(...)`, `StoreDocument.fromSchema(...)`, `DriftPolicy.decide(...)`, `SchemaVersioning.next(...)`, `SchemaFile.layer` and the other members the table does not name need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `defineConfig`, `isSchemastoreConfig` | the same names, in `SchemastoreConfig` |
| `SchemastoreConfig` as a type, `SchemastoreConfigInput` | `SchemastoreConfig.SchemastoreConfig`, `SchemastoreConfig.Input` |
| `CatalogInput`, `SchemaEntryInput`, `FrozenVersion`, `ResolvedSchema` | the same names, in `SchemastoreConfig` |
| `HostedSchema` as a type or after `instanceof` | `HostedSchema.HostedSchema` |
| `HostedSchemaVersionsInput` | `HostedSchema.VersionsInput` |
| `GitHubHostedSchemaInput`, `CustomHostedSchemaInput` | `HostedSchema.GitHubInput`, `HostedSchema.CustomInput` |
| `SCHEMASTORE_ID_BASE`, `SCHEMASTORE_CATALOG_BASE` | `HostedSchema.ID_BASE`, `HostedSchema.CATALOG_BASE` |
| `SchemaTarget` as a type | `SchemaTarget.SchemaTarget` |
| `CatalogEntry.assemble` | `CatalogEntry.make` |
| `CatalogEntry` as a schema or a type, `CatalogEntry.make({ name, description, fileMatch, url })`, `CatalogEntry.fields` | `CatalogEntry.CatalogEntry`, `CatalogEntry.CatalogEntry.make(...)`, `CatalogEntry.CatalogEntry.fields` |
| `CatalogLintFinding` | `CatalogEntry.LintFinding` |
| `SchemaVersion`, `SchemaLayout`, `CatalogUrls`, `InvalidSchemaVersionError` | the same names, in `SchemaVersioning` |
| `SchemastoreVersion.of` | `SchemastoreVersion.get` |
| `StoreDocument` as a type, `StoreDocumentOptions` | `StoreDocument.StoreDocument`, `StoreDocument.Options` |
| `DRAFT_07_META_SCHEMA`, `SchemaConversionError`, `UndeclaredAnnotationKeyError` | the same names, in `StoreDocument` |
| `annotateEncodedKey` | `EncodedKey.annotate` |
| `StructWithAdditional(...)`, `WithAdditional` | `StructWithAdditional.StructWithAdditional(...)`, `StructWithAdditional.WithAdditional` |
| `KeywordFamily` | `KeywordFamilies.Family` |
| `AnnotationEdit`, `ChangeAction`, `ChangeDecision`, `ChangeRules`, `ChangeRulesInput`, `OnDrift` | the same names, in `DriftPolicy` |
| `DriftOptions`, `DriftPreset`, `DriftTolerance`, `DriftVerdict` | `DriftPolicy.Defaults`, `DriftPolicy.Preset`, `DriftPolicy.Tolerance`, `DriftPolicy.Verdict` |
| `SchemaChange`, `KeywordChange`, `KeywordChanges` | the same names, in `DocumentDiff` |
| `DocumentLintFinding` | `DocumentLint.Finding` |
| `SchemaFile` as a service or a type | `SchemaFile.SchemaFile` |
| `SchemaFileShape`, `SchemaWriteOptions` | `SchemaFile.Shape`, `SchemaFile.WriteOptions` |
| `CheckResult`, `WriteResult`, `WriteChange`, `WriteOutcome`, `SchemaFileReadError`, `SchemaFileNotFoundError`, `SchemaFileWriteError` | the same names, in `SchemaFile` |
| `SchemaPipelineOptions` | `SchemaPipeline.Options` |
| `PipelineResult`, `PipelineCheckResult`, `PipelineFinding` | `SchemaPipeline.Result`, `SchemaPipeline.CheckResult`, `SchemaPipeline.Finding` |
| `DriftEnforcement`, `RefusedSchemaChange`, `SchemaGateError`, `SchemaChangeRefusedError` | the same names, in `SchemaPipeline` |
| `SchemaValidator`, `InstanceValidator` as a service or a type | `SchemaValidator.SchemaValidator`, `InstanceValidator.InstanceValidator` |
| `SchemaValidator.noop`, `InstanceValidator.noop` | `SchemaValidator.layerNoop`, `InstanceValidator.layerNoop` |
| `SchemaValidatorShape`, `InstanceValidatorShape` | `SchemaValidator.Shape`, `InstanceValidator.Shape` |
| `SchemaValidatorOptions`, `InstanceValidatorOptions` | `SchemaValidator.Options`, `InstanceValidator.Options` |
| `SchemaValidatorError`, `ValidationFinding` | `SchemaValidator.SchemaValidatorError`, `SchemaValidator.Finding` |
| `InstanceValidatorError`, `InstanceFinding` | `InstanceValidator.InstanceValidatorError`, `InstanceValidator.Finding` |
| `CanonicalJsonOptions` | `CanonicalJson.Options` |
| `CanonicalJsonError`, `NonJsonValueError`, `JsonDepthExceededError` | the same names, in `CanonicalJson` |

- **`CatalogEntry.make` is another function now.** It was the class's own constructor, which takes `url` and `versions` as written, and it is the old `assemble`, which takes `baseUrl` and version labels. The typecheck reports an old call. No pattern looks for it, because the new call is spelled the same: in JavaScript, search `CatalogEntry.make` by hand.
- `yield* SchemaFile` and `Layer.succeed(SchemaValidator, ...)` name a namespace where a service belongs, and the typecheck rejects both. In a file it does not read, they fail when they run. So does a `schemastore.config.ts` that no `tsconfig.json` includes: `defineConfig` is `undefined` there, and `effected schema` exits with the config's load error. Search the config files by hand.
- `SchemaFile.write`, `.check` and `.read` stay members of the service, not of the module.
- No pattern finds an old name under an import alias or in a file that holds only a namespace import (`Schemastore.ChangeRules`). The typecheck reports each.
- The patterns also match correct code: a flat name imported from `@effected/plugin`, a member imported by name from its subpath, and a name of your own or of another package with the same spelling. Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- `@effected/engine`'s `schema` entry takes and answers these values under the new names: `SchemaRun`'s `validator` layer provides `SchemaValidator.SchemaValidator`, under the same key. `AjvValidator.layer` and `AjvInstanceValidator.layer` need no change, and the engine re-exports none of these names.
- A package that inlines these declarations with `bundledPackages` in its `effected.toml` has to cover the subpaths. An entry without a glob matches only the specifier it spells, so `"@effected/schemastore"` alone leaves an import of `@effected/schemastore/HostedSchema` external, and the build still passes. Write `"@effected/schemastore/*"` beside it. Find the entries with `git grep -n "bundledPackages" -- "*.toml"`.
- `Effect.catchTag("SchemaChangeRefusedError", ...)` and every other tag need no change, and an error of one is still `instanceof` its class.
- A test that replaces `SchemaPipeline.run` or another of these functions with `vi.spyOn` no longer works on a module. Provide `SchemaValidator.layerTest` and an in-memory `FileSystem` instead, or use `vi.mock("@effected/schemastore/SchemaPipeline", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use. `@effected/schemastore/CanonicalJson` loads no file IO and no pipeline.
