# The config file

`schemastore.config.ts` is the whole schema setup of a repository: which
Effect Schemas become documents, what the SchemaStore catalog entry says,
and what each kind of change to a document may do (its drift rules). The
CLI finds it by walking upward from the working directory (`.ts`, `.mts`,
`.js`, `.mjs` are all recognised), or takes an explicit path as the
positional argument — the form repositories with a `lib/scripts/` convention
use.

The module is loaded through `jiti` created against the config file's own
path, so its relative specifiers and its imports resolve from the consumer's
tree. Your schemas are built with the repository's own `effect`; the tool
runs on the copy built into `@effected/plugin`. The two meet safely, because
Effect recognises a schema, a class and its annotations by string keys, not
by which copy built them, and every value of `@effected/schemastore` is
recognised by a `Symbol.for` brand. What the tool does check is the version
each config value is stamped with: build the config's values from
`@effected/plugin`, whose root exports the authoring surface from the tool's
own copy, and the stamp always matches. A value from the repository's own
`@effected/schemastore` matches while that copy is at the version the tool
carries, which `catalog:effected` keeps true; at another version the command
fails with exit `2` naming both versions (see `ci-gate.md`).

## `defineConfig`

The default export is a `defineConfig(...)` value: a required config
`name`, and the schemas keyed by schema name.
Write it as `defineSchemastore` from `@effected/plugin`, which is
`defineConfig` from the tool's own `@effected/schemastore` under the tool's
name. A repository with only `@effected/mcp` installed imports `defineConfig`
from `@effected/schemastore/SchemastoreConfig` instead; the value is identical.
`defineConfig` is pure — no IO, no Effect — and validates the whole input,
derives every `$id`/`path`/catalog URL from ONE layout, fills drift
defaults, assembles every catalog entry, and brands the result so the
loader recognises it. A malformed config fails typed at load (exit `2`)
rather than as a `TypeError` deep in the pipeline.

```ts
import { defineSchemastore } from "@effected/plugin";
import { OkfitConfig } from "./src/config-schema.js";

export default defineSchemastore({
  name: "okfit",
  outputDir: "schemas",
  baseUrl: "schemastore",
  schemas: {
    okfit: {
      schema: OkfitConfig,
      versions: ["1.0"],
      // Reword freely; refuse a lost title or description; bump a contract change.
      drift: { annotations: { removed: "refuse" } },
      catalog: { description: "okfit configuration", fileMatch: ["okfit.toml", ".okfit.toml"] },
    },
  },
});
```

A first-run config declares a single label. A second label is appended to
`versions` only once the first is hosted and its file already exists on
disk — see "The lifecycle" in `drift-and-versioning.md`; naming an extra
label before its file exists fails the build with
`FrozenVersionMissingError`.

Self-hosted, the same entry takes
`baseUrl: "https://raw.githubusercontent.com/o/r/main/schemas"` and derives
`schemas/1.1/okfit-1.1.json` (the `"versioned"` layout) instead of the flat
SchemaStore file.

When the application also writes `$schema` into its own output, do not
re-derive that URL in `src/`. Build the identity once with `HostedSchema`
and hand the same value to both sides. Runtime code imports it from
`@effected/schemastore`, its own dependency, which stays on
`catalog:effected` so the stamp matches the tool's. A `HostedSchema` only the
config uses imports from `@effected/plugin` instead:

```ts
// src/schema/output.ts
import { HostedSchema } from "@effected/schemastore";
import { Schema } from "effect";

export const OutputSchema = HostedSchema.github({
  repo: "o/r", path: "schemas", name: "okfit", versions: ["1.0", "1.1"],
});
export const Output = Schema.Struct({ $schema: Schema.Literal(OutputSchema.$id) });

// schemastore.config.ts
schemas: { [OutputSchema.name]: { schema: Output, hosted: OutputSchema } }
```

`HostedSchema.github({ repo, branch = "main", path?, appendVersion?, ... })`,
`HostedSchema.schemastore({ name, ... })` and
`HostedSchema.custom({ baseUrl: string | URL, ... })` each validate the
identity and throw a plain `Error` naming the reason; `$id`, `url` and
`fileName` answer the current document, `idFor`/`urlFor`/`fileNameFor` any
advertised version. The parsed version list is the `resolvedVersions` getter;
`versions` is the option as given (unparsed labels, absent when unversioned).

### `schemas` — a record keyed by file base name

The key IS the schema's `name` — every derived `path`, `$id` and catalog
URL is built from it, `outputDir`, `baseUrl` and `layout` through ONE
`HostedSchema`, so they cannot disagree with each other. A typo'd key
anywhere in the config is named and rejected, never ignored. **There is no `$id` override.** The key must be a simple file base
name: non-empty, no separators, no whitespace.

| Field | Required | Meaning |
| --- | --- | --- |
| `schema` | yes | the Effect Schema the document is generated from |
| `hosted` | no | a `HostedSchema`; supplies `baseUrl`, `versions`, `current` and `layout`, which must then not be spelled here, and its `name` must equal the key |
| `versions` | no | every version label this schema advertises; omit for an unversioned schema. An empty array is rejected. Two labels that compare equal under `SchemaVersioning.Order` (`"1.2"` and `"1.2.0"`) are rejected as one version spelled twice |
| `current` | no, requires `versions` | which label is generated at this entry's `path`/`$id`; the rest become frozen files. Defaults to the newest label |
| `baseUrl` | with a top-level default | `"schemastore"` (expands `$id` to `json.schemastore.org`, the catalog URL to `www.schemastore.org`, forces the `"flat"` layout) or an `https://` URL used as one base for both |
| `layout` | no | `"flat"` or `"versioned"`; defaults to `"versioned"` for a custom `baseUrl`, rejected under `baseUrl: "schemastore"` |
| `appendVersion` | no, default `true` | whether a versioned file carries the `-<version>` suffix; `false` gives `<version>/<name>.json` and requires the `"versioned"` layout. Owned by `hosted` when given |
| `drift` | no | this schema's drift rules: a preset (`"open"`, `"semantic"`, `"strict"`) or `{ annotations, contract }`, resolved over the config's top-level `drift` so a field left out keeps the config's. Forwarded to the target as `changes` |
| `catalog` | required under `baseUrl: "schemastore"` | `{ name?, description, fileMatch }` — the catalog entry to assemble for this schema; `name` is its display name, defaulting to the key |
| `jsonSchema` | no | core's `ToJsonSchemaOptions`, forwarded to generation for this target only; objects are closed by default, `{ onExcessProperty: "ignore" }` reopens this one document |
| `rootAnnotations` | no | forwarded to the target |

Every OTHER advertised version besides `current` becomes a **frozen**
file — one that already exists on disk, advertised by the catalog and
verified by the CLI before anything is generated, never regenerated. A
schema that advertises a frozen label with no file on disk fails the
build typed with `FrozenVersionMissingError`, and nothing is written for
any schema.

`defineConfig` rejects two spellings of one version under one name: `1.2`
and `1.2.0` are the same version (missing components read as `0` for
ordering), so declaring both is an error rather than two files.

### `name` — the config's identity

`name` is required and top-level: a simple file base name (no separators,
no whitespace), the base name of the catalog slice this config owns.
Configs whose catalogs share a directory — several `schemastore.config.ts`
files writing into one `outputDir` — must carry names distinct
**case-insensitively**: on a case-insensitive volume (macOS) `docs` and
`Docs` are one slice file, and each build silently overwrites the other.
When `<name>.json` is not listed but the volume resolves it to the one
file whose name matches only by case (a case-insensitive volume), the
config claims that file and its slice line says
`claimed <path> by case-folded match for "<name>"`. On a case-sensitive
volume nothing is claimed: that file is another slice, so a case-only
rename leftover blocks the merged catalog until you delete it, like any
rename leftover. Omitting it
fails with `defineConfig: name is required — the base name of this config's
catalog slice (<catalogDir>/<name>.json)`.

### `catalog` — one slice per config, one merged catalog

Each schema's `catalog` block carries `description` and `fileMatch`;
`url` and `versions` are **derived** from the schema's own key,
`baseUrl`, `layout` and `versions` — never written by hand, so a version
bump on a schema and its catalog entry cannot disagree. The entry's
`name` defaults to the key too; an optional `catalog.name` sets a
descriptive display name instead, and changes nothing else — the key
still names the file, `$id` and every URL:

```ts
config: {
  schema: Config,
  hosted: HostedSchema.github({ repo: "o/r", path: "schemas", name: "config", versions: ["3.0"], appendVersion: false }),
  // schemas/3.0/config.json, advertised in the catalog as "tool.config.toml"
  catalog: { name: "tool.config.toml", description: "tool configuration", fileMatch: ["tool.config.toml"] },
},
```

Catalog names are unique within a config: `defineConfig` rejects two
cataloged schemas whose entries resolve to one name — a `catalog.name`
equal to another cataloged schema's key included — naming both keys. Every schema's
assembled entry lands in the config's **slice**, `<catalogDir>/<name>.json`
— a bare catalog entry array, never one file per schema, rewritten
wholesale so a removed schema's entry drops out. `catalogDir` defaults to
`<outputDir>/catalogs`.

The command also maintains the **merged** `catalog.json` in `catalogDir`'s
parent — `<outputDir>/catalog.json` by default, the URL a host serves —
as the union of every slice in `catalogDir`, sorted by `url`. The running
config's own slice is replaced by the entries it computes now (when it
declares any), so every config sharing the directory produces the
identical merged file and `check` is green for all of them once each has
built. A config that drops its last `catalog` block leaves its slice
orphaned: `check` fails on it, and the merged catalog keeps advertising
its entries until the slice is deleted by hand. Two slices
advertising one `url` or one `name`, or a slice that is not a catalog
entry array, blocks the merged file (`CatalogMergeError`, exit `1`) until a config or
slice is fixed.

`catalogDir` holds slices only — every `*.json` file directly in it is
read as one — so `defineConfig` rejects a `catalogDir` that is
`outputDir`, that is the merged catalog's own path, or that a derived
document sits in. Keep hand-written files out of it. A slice that cannot
be read, or that carries a key a catalog entry does not declare, blocks
the merge like an unparseable one.

**Every config that shares a merged catalog must share the same
`catalogDir`, under names unique case-insensitively.** Two sibling directories (`schemas/catalogs` and
`schemas/more`) both merge into `schemas/catalog.json`, each from its own
slice set, and overwrite each other; no single config can see the other
directory, so nothing reports it.
[multi-config.md](multi-config.md) walks through a two-config layout end to
end.

That derivation fixes the file layout under a custom `baseUrl`: each
versioned schema's `path` sits directly under the directory `baseUrl`
names, and its `$id` is that exact URL by construction (there is no
override to drift from it). The convention is therefore a flat layout:

```text
schemas/
  catalog.json
  catalogs/
    my-tool.json
  my-tool-1.0.json
  my-tool-1.1.json
```

with `baseUrl: "https://…/main/schemas"` and each `$id` equal to
`https://…/main/schemas/my-tool-1.1.json`. Set `layout: "versioned"` (the
default for a custom `baseUrl`) to nest each version under its own
directory instead.

`fileMatch` is written through as given. SchemaStore reviewers reject generic
patterns (`*.json`, `config.toml`) and ask for complex globs to be expanded
into simple ones; `CatalogEntry.lintFileMatch(patterns)` answers those
findings as values, so a test can assert on them before a reviewer does.

### `drift` and `onDrift` — the rules every schema is held to

`drift` is a top-level default each entry may override: a preset name or the
rules spelled out.

```ts
type ChangeAction = "write" | "bump" | "refuse";
type DriftTolerance =
  | "open" | "semantic" | "strict"
  | {
      annotations?: ChangeAction | { added?: ChangeAction; changed?: ChangeAction; removed?: ChangeAction };
      contract?: ChangeAction;
    };
```

`"open"` writes every change, `"semantic"` (the default) writes annotations
and needs a version bump for a contract change, and `"strict"` needs a bump
for any change. A field left out keeps the `"semantic"` action, or, on a
schema entry, the config's own. A `bump` on a schema with no pinned version is
a `refuse`, so under the default an unversioned or prerelease schema's
contract change is refused — say `drift: "open"` while you iterate. What each
action does, the lifecycle and the report are in `drift-and-versioning.md`.

`onDrift` (`"error" | "warn"`) is top-level and run-wide, never overridable
per schema. Together they default to `{ policy: "semantic", onDrift: "error" }`
(`DriftPolicy.defaults`). `--drift=<preset>` replaces every schema's own rules
for one run, `--allow=annotations|contract` writes one kind of change over
them, and `--on-drift` overrides the config's top-level `onDrift`. The JSON
report gives every schema its resolved `rules` and the `action` they call
for; a report-level `drift.override` appears only when a flag replaced or
widened the rules.

A `published` key fails `defineConfig` (exit `2`) with a message naming
`drift` and its presets, and `drift: "allow"` fails naming `"open"`. To
migrate: `published: false` becomes `drift: "open"`, `published: true` is
deleted, and `"allow"` is now `"open"`.

## Path resolution

Relative `outputDir`, `catalogDir`, and every derived schema/frozen `path`
resolve against the **config file's directory**, never the working
directory. A root-level `effected schema build packages/x/schemastore.config.ts`
and a `pnpm --filter x schema:build` must write identical files. Absolute
paths pass through unchanged, so an existing `resolve(REPO_ROOT, …)`
`outputDir` keeps working.

## Reading a config back in code

`SchemastoreConfig.isSchemastoreConfig(value)`, from `@effected/schemastore`, recognises a `defineConfig` result — the check
the loader runs on a module's default export. A test that wants the same
targets the CLI sees imports the config module and reads `.schemas`, an
array of `ResolvedSchema` (`{ name, target, frozen, catalog?, hosted? }`);
each `target.changes` is the resolved `ChangeRules` the schema is held to.
`SchemaTarget.make` survives unchanged as the library-level primitive for a
caller driving `SchemaPipeline` directly; `defineConfig` lowers each config
entry onto it.
