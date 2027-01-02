# Migrating a generator script

Repositories that adopted `@effected/schemastore` before the `effected schema` command each own a
`lib/scripts/generate-schema.ts`: a `targets` array, a `--check` flag that
calls `SchemaPipeline.check`, a `--force` flag that switches the pipeline's drift guard off
(`drift: "report"`; `contractChanges: "allow"` in an older script), a
per-result log line, a `SchemaChangeRefusedError` (or `SchemaContractChangeError`) handler
that names the next version, sometimes a `CATALOGUED` constant and a
hand-rolled catalog-entry write — plus a `__test__/generate-schema.test.ts`
that imports `targets` and asserts `SchemaPipeline.check` finds nothing to
write. Stripped of comments they are one program, and the command is that
program. What varies between them is exactly the config it takes.

## The mapping

| In the script | In the config / CLI |
| --- | --- |
| `export const targets: ReadonlyArray<SchemaTarget> = [ … ]` | `defineConfig({ name, outputDir, schemas: { <name>: { schema, … } } })` — a config `name` (its catalog slice's base name), then one entry per schema, keyed by its file base name |
| `resolve(REPO_ROOT, "schemas", …)` paths | `outputDir` plus paths resolved against the config file's directory (absolute paths still pass through) |
| `SchemaVersioning.parseResult("5.0.0")` + `Result.getOrThrowWith` | `versions: ["5.0.0"]` (and `current`, if not the newest) — `defineConfig` parses each label and throws naming an invalid one |
| `SchemaVersioning.fileName(name, version)` in `path` | derived — `$id`, `path` and every catalog URL come from the schema's key, `outputDir`, `baseUrl` and `layout`; there is no `path` or `$id` to spell by hand |
| `const JSON_SCHEMA_OPTIONS = { onExcessProperty: "error" }` shared across targets | nothing — closed objects are the default; `jsonSchema: { onExcessProperty: "ignore" }` only on an entry that must stay open |
| `const SCHEMA_URL = \`${BASE}/${VERSION}/${name}-${VERSION}.json\`` re-derived in `src/` for `Schema.Literal` | `HostedSchema.github({ repo, path, name, versions })` built once in `src/`; `Schema.Literal(hosted.$id)` there and `{ schema, hosted }` in the config |
| `--check` / `--dry-run` → `SchemaPipeline.check` | `effected schema check` |
| `--force` / `--allow-contract-change` → `drift: "report"` (or `contractChanges: "allow"`) | `--force` (sugar for `--drift=open`), or `--allow=contract` to write only contract changes for one run |
| `const CATALOGUED = false` selecting `"report"` vs `"enforce"` (or `"allow"` vs `"block-versioned"`) | `drift: "open"` on the schema entry while it is not catalogued; delete the key (the default `"semantic"` rules) when the entry is accepted |
| `CatalogEntry.make({ name, description, fileMatch, baseUrl, versions })` + `Schema.encodeSync` + a file write | the `catalog: { description, fileMatch }` block on each schema entry — `url` and `versions` derive from the schema's own key and `versions`, `name` defaults to the key (an optional `catalog.name` keeps a script's descriptive display name), and every entry lands in the config's slice `<catalogDir>/<name>.json`, merged into `catalog.json` beside `catalogDir` |
| a previous hosted label kept as a second `SchemaTarget` in the array | append the new label to `versions` and set `current`; the old label freezes and is verified, not regenerated |
| the `SchemaChangeRefusedError` (or `SchemaContractChangeError`) handler printing `version → nextVersion` | the schema's `drift` row, which says `needs a version bump, suggest Y`, and `nextVersion` in the JSON report |
| per-result `Effect.logInfo` of advisory findings | each schema's `findings` in the JSON report; a failed gate prints its schema's findings as issue lines |
| `NodeServices.layer` + `SchemaFile.layer` + `SchemaValidator.layer` wiring | the command's own runtime (the engine is `AjvValidator.layer` from `@effected/engine/schema`; the library ships only the contract) |
| `__test__/generate-schema.test.ts` asserting nothing would be written | `schema:check` in CI |
| `"generate-schema": "tsx lib/scripts/generate-schema.ts"` | `"schema:build": "effected schema build"`, `"schema:check": "effected schema check"` |

## Steps

1. Add `@effected/plugin` as a root devDependency through `catalog:effected`.
   Keep `effect` and `@effected/schemastore`.
2. Write `schemastore.config.ts` (default-exporting `defineSchemastore(...)` from `@effected/plugin`) beside the script (or at the repository
   root, where upward discovery finds it). Set the required top-level
   `name` — a simple file base name (no separators, no whitespace) that is
   the base name of this config's catalog slice `<catalogDir>/<name>.json`,
   unique case-insensitively among every config sharing that `catalogDir`.
   Set `outputDir` to the directory
   the script wrote into, and for each target turn the `SchemaTarget.make`
   call into a keyed `schemas.<name>` entry: `name` becomes the key, `$id`
   and `path` are dropped (they are now derived), and `version` becomes
   `versions: [version]`.
3. Decide each schema entry's drift rules. A label that is already in the
   SchemaStore catalog keeps the default `"semantic"` rules (no `drift` key);
   one still being iterated on gets `drift: "open"`. An unversioned schema
   needs `drift: "open"` to keep rewriting through a contract change: the
   script's pipeline guard let it through, but under the default
   rules it has no label to bump, so `check` refuses it (exit `1`).
4. If the script wrote a catalog entry, replace the assembled call with a
   `catalog: { description, fileMatch }` block on the matching schema entry —
   `name`, `url` and `versions` are now derived, never written. Set
   `baseUrl`/`layout` so the derived layout matches where the script actually
   wrote files: `baseUrl: "schemastore"` for a flat SchemaStore-hosted layout,
   or a custom `https://` `baseUrl` with `layout: "flat"` or `"versioned"`
   otherwise. A layout the config derives that does not match the script's
   old file locations means renaming files on disk — treat that move as the
   version bump it is, since it changes a URL a consumer may pin.
5. Replace the `generate-schema` script with `schema:build` and
   `schema:check`; point turbo's `build` at `schema:build`.
6. Run `pnpm schema:check`. A `✓ current` verdict with every schema counted
   `unchanged` (exit `0`) proves the
   config reproduces the committed documents; a `would write` row (exit `1`,
   stale) means a target moved in translation — diff the generated file
   before trusting the config. `FrozenVersionMissingError` (exit `1`) means
   a `versions` label the config now advertises has no file on disk yet —
   either the file needs to be generated once as `current` and then frozen,
   or the label does not belong in `versions`.
7. Delete the script, its drift test, the `CATALOGUED` constant, the
   hand-written catalog-entry write, and `tsx` if nothing else used it. The
   remaining `__test__` files that assert on the *documents* (decoding a
   fixture against the emitted schema, say) stay — they test the schema, not
   the generator.

## What does not move

- The Effect Schemas and their annotations stay where they are; the config
  imports them.
- A runtime payload that still needs to stamp its own `$schema` field (an
  exported `SCHEMA_URL`-style constant, say `TSCONFIG_SCHEMA_URL`) keeps
  that exported identifier — the config no longer spells `$id` by hand, so
  derive both the constant and the config's implicit `$id` from the same
  name, base URL, version and layout through `SchemaVersioning.schemaUrl`,
  never by writing the URL out twice.
- Any test that imported `targets` from the script now imports the config's
  default export and reads `.schemas`.

## Moving off the retired `schemastore` bin

A repository that already runs `schemastore build|check|validate` from
`@effected/schemastore-cli` changes the things below; the exit codes stay as
they were:

- Replace the `@effected/schemastore-cli` devDependency with `@effected/plugin`
  (`catalog:effected`).
- Rewrite each script and workflow step: `schemastore build` becomes
  `effected schema build`, and likewise `check` and `validate`.
- Switch the config's imports to `@effected/plugin`: `defineSchemastore`
  for `defineConfig`, and `HostedSchema`, `SchemaTarget` and the rest by
  their own names. `defineConfig` from `@effected/schemastore/SchemastoreConfig` works too
  while that copy is at the version the tool carries.
- A program that imported `AjvValidator` or `AjvInstanceValidator` from the old
  package imports them from `@effected/engine/schema`.
- Replace each `published` key and the old drift spellings, which no longer
  load: `published: false` becomes `drift: "open"`, `published: true` is
  deleted, and `drift: "allow"` / `--drift=allow` become `"open"` /
  `--drift=open`. A schema that had neither and is unversioned now has its
  contract changes refused (exit `1`) until it says `drift: "open"`.
