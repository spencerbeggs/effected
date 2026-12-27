---
type: Interface
title: "The effected schema commands: build, check and validate"
description: "The contract of effected schema build, check and validate: the config file they load, the drift table and onDrift policy, the flags, the exit codes, the version-mismatch refusal, the catalog slices and merged catalog, and the report as a terminal, a pipe, a CI log, an agent and a step summary read it at the quiet, default and verbose levels; the MCP tools return the same verdicts as data."
status: draft
x-okfit-kind: cli
resource: ../../packages/cli/src/commands/schema
tags:
  - dx
  - ci
  - release
sources:
  - id: design
    resource: ../../docs/superpowers/specs/2026-11-04-effected-schema-design.md
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-11-04T00:00:00Z
  - id: runner
    resource: ../../packages/engine/src/schema/Runner.ts
  - id: schema-run
    resource: ../../packages/engine/src/schema/SchemaRun.ts
  - id: execute
    resource: ../../packages/cli/src/commands/schema/execute.ts
  - id: pipeline
    resource: ../../packages/schemastore/src/SchemaPipeline.ts
  - id: view
    resource: ../../packages/cli/src/render/from/schema.ts
  - id: validate-view
    resource: ../../packages/cli/src/render/from/validate.ts
  - id: lines
    resource: ../../packages/cli/src/render/Lines.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T00:19:09Z
x-okfit-integrity:
  generated:
    body: ee0f09d45925a773
---

# The effected schema commands: build, check and validate

`effected schema` is the command-line half of
[`@effected/schemastore`](../modules/schemastore.md): it loads a
`schemastore.config.ts`, builds or checks every schema and catalog entry the
config declares under each schema's drift rules (what a change may do: write,
need a version bump, or be refused), and validates a payload against a
published document. It is a command of the
[effected tool](../decisions/one-tool-beside-the-libraries.md): the flags and exit
codes live in [`@effected/cli`](../modules/cli.md), the logic in
[`@effected/engine`](../modules/engine.md)'s `./schema` subpath, and the
[`effected-mcp`](../modules/mcp.md) tools answer the same verdicts as data
([why it moved here](../decisions/schema-commands-live-in-the-tool.md)).[^design]

```text
effected schema build [config] [--drift=open|semantic|strict] [--allow=annotations|contract]... [--on-drift=error|warn] [--force] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
effected schema check [config] [--drift=…] [--allow=…]... [--on-drift=…] [--force] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
effected schema validate <payload.json> [config] [--schema <path|$id|url>] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
```

## The config contract

The commands load a config module, `schemastore.config.ts` (also `.mts`, `.js`,
`.mjs`), found by walking upward from the working directory, or the file named
by the optional positional argument. Within one directory the order is the one
just listed, so `.ts` beats `.mjs`. Whichever way it is found, a missing config
is `NoConfigError` at exit `2`, and its message names the file names looked for,
the directories searched and an example using a path.

The module is loaded through `jiti` created against the **config file's own
path**, so its relative specifiers and its `effect` / `@effected/schemastore`
imports resolve from the consumer's tree, never from the tool's. The default
export is a `defineConfig(...)` value from `@effected/schemastore`, which the
carrier re-exports as `defineSchemastore`, so a config can import it from
`@effected/plugin` (the carrier's root stays cheap to import: it reaches no front
end, no ajv and no Ink). The fields, the hosting and version rules and the
`HostedSchema` shorthand are
[the library's](../modules/schemastore.md#the-config-contract-defineconfig-and-drift-rules);
what the commands add is below.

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

- The loader re-checks the shapes a forged brand could carry past
  `defineConfig` by decoding the export against one Schema struct of every field
  the pipeline and the drift policy dereference, and reports every issue at once
  as `SchemastoreConfigLoadError` (exit `2`) before any path is resolved. The decode only
  validates; the module's own export, brand intact, is what loads.
- Relative `outputDir`, `catalogDir` and every derived schema or frozen `path`
  resolve against the **config file's directory**, never the working directory,
  so `effected schema build packages/x/schemastore.config.ts` from the root and a
  filtered package script write identical files. Absolute paths pass through.
- `name` is the config's identity and the base name of the catalog slice it owns.
  `catalogDir` defaults to `<outputDir>/catalogs`, so the merged catalog lands at
  `<outputDir>/catalog.json`. Every config sharing a merged catalog must share
  one `catalogDir`, and their `name`s must be distinct **case-insensitively**: on
  a case-insensitive volume `docs` and `Docs` name one slice file and overwrite
  each other with both builds exiting `0`, which a bare-array slice cannot
  detect. A `catalogDir` that is `outputDir`, the merged catalog's own path, or a
  directory a derived document sits directly in is rejected, by `defineConfig`
  and again by the loader on resolved paths.
- `onDrift` is run-wide and top-level only; `drift` is a top-level default each
  schema may override, a field a schema leaves out keeping the config's own;
  command-line flags override the effective rules for one run.
- A `published` key, from the model the rules replaced, fails `defineConfig`
  (so `SchemastoreConfigLoadError`, exit `2`) with a message naming `drift` and its
  presets; so does the renamed `drift: "allow"`, naming `"open"`.
- The config is evaluated afresh on every call, along with the TypeScript and
  JSON it imports; what that cannot reach is
  [a limitation of the long-lived server](../limitations/mcp-config-reload-cache.md).

## Drift

`SchemaPipeline` classifies each target's change as `none`, `created`,
`annotations` (documentation-only keywords) or `contract` (anything a validator
asserts or a tool writes into an instance).[^pipeline] Each schema's drift rules
then say what a build does with it: one action for a contract change and one per
kind of annotation edit (`added`, `changed`, `removed`, read from the change's
keyword list), each of:

- `write`: rewrite the document in place.
- `bump`: refuse, and suggest `nextVersion`; moving the schema to the next label
  (a new file) clears it. A schema with no pinned version (unversioned, or a
  prerelease label) has nothing to bump, so `bump` is reported as `refuse`.
- `refuse`: refuse with no suggestion; only `--allow` or `--force` writes it.

The strictest action any part of the change calls for wins. `drift` names a
preset or spells the rules out:

| `drift` | annotation edit | `contract` |
| ----------------------------------------- | --------------------------- | ---------- |
| `"open"` | write | write |
| `"semantic"` (the default) | write | bump |
| `"strict"` | bump | bump |
| `{ annotations: { removed: "refuse" } }` | added, changed write; removed refuse | bump |

`DriftPolicy.decide` is the one decision, and `SchemaPipeline`'s
`drift: "enforce"` guard reads the same rules, so the library and the tool hold a
document to one policy; the `Runner` switches the guard off
(`drift: "report"`) and decides over each `check` result itself, so the
two never both hold a write. A schema whose action is not `write` is **drift**.

`onDrift` then decides what **drift** means:

- `error` (the default): nothing is written for ANY schema, because a partial
  write would leave a repository half-bumped; exit `1` with `DriftError`, which
  carries `drifted: [{ $id, change, action, version?, nextVersion? }]` and
  renders one line per schema, worded by its action (`needs a version bump →
  suggest 1.3`, or `is refused by its rules`), then the ways out: bump the
  marked versions, change the schema's rules, or `--allow=<kind>` / `--force`.
- `warn`: write anyway, exit `0`, one warning per drifting schema. The warning
  is an issue in the report, on stdout with the rest of it and annotated in a CI
  log; it is not a separate stderr line. This is the posture for an automated
  dependency-bump workflow, where the bump should land and the summary should
  shout. Under `check` nothing is refused either, so a drifting schema's outcome
  is `would-write`, with the drift on its `verdict`: the check is stale and
  exits `1`, because a build would write the document.

**Gate failures are not drift**: lint warnings and ajv strict-mode findings fail
both commands regardless of `onDrift` or the rules, because a document the
editors cannot load has no warn-and-write mode.

### Flags over the rules

- `--drift=<preset>` replaces every schema's own rules with a preset for one run.
- `--allow=annotations` / `--allow=contract` (repeatable) set every action of
  that kind to `write`, over `--drift` or each schema's own rules.
- `--force` is `--drift=open`.

**Exit-code contract change.** The codes are the ones below, but a default config
now reaches exit `1` where it used to exit `0`: with no `drift` stated, the
`semantic` default holds a contract change to a bump, and an unversioned or
prerelease schema has nothing to bump, so its contract change is refused (drift,
exit `1` under `onDrift: error`). The old default treated every schema as
unpublished and wrote it. A config that wants the old behaviour says
`drift: "open"`.

## Commands

- Before anything is generated, the `Runner` walks every advertised frozen
  version. A label with no file on disk fails typed with
  `FrozenVersionMissingError` (reported first). A file that is there is read and
  must declare the `$id` its `FrozenVersion` entry derives; a different `$id`,
  none, or text that does not parse fails `FrozenVersionIdMismatchError`,
  carrying `mismatched: [{ name, version, path, expected, actual?, reason }]`
  with `reason` one of `"mismatch"`, `"absent"` or `"unparseable"`. Either way
  nothing is written for any schema (exit `1`): a catalog must never point a
  frozen label at a 404, and a `baseUrl` change is a re-publish event for every
  frozen label.[^runner]
- `build` generates, gates, applies the drift table, writes what passes
  (content-compared, so unchanged files are untouched) and writes the config's
  catalog slice and the merged catalog the same way. Each catalog file is read
  once (`NotFound` means absent, so a build creates it) and compared by parsed
  content with the library's `CanonicalJson.equals`, so key order is a
  serialization detail and unparseable text is simply different and gets
  repaired. Both modes also probe the sibling shapes of every derived path
  (`SchemaVersioning.fileName` has exactly four per name and label) for every
  label the config still declares, and report each FILE that exists and that no
  target, frozen version, catalog slice or merged catalog claims as `orphaned`:
  the document an `appendVersion` flip or a `layout` change left behind. Stale
  under `check`, reported but **never deleted** under `build`. Nothing else on
  disk is read: `outputDir` is never listed, because it may be shared with
  another config or the repository root ([why](../decisions/output-dir-is-never-exclusively-owned.md)).
- `check` is the identical walk with **no writes**, and because it is the CI
  drift gate it ALSO exits `1` whenever a build would write anything: a committed
  schema or catalog entry that differs from what the config generates, or is
  missing, is stale, and the message says to run `effected schema build` and
  commit the result (`StaleError`, evaluated after the gate and drift verdicts).
  Orphaned outputs count toward the same `StaleError` but are carried in its
  `orphaned` field, so the final line names the remedy a build cannot supply.
  Never-writes is one predicate, not a separate code path: both modes share one
  `SchemaFile`, and `Runner` gates every write on a single `writing` predicate
  (`mode === "build" && !refused`). Because `check` reports what `build` would
  do, it also reports `held` for the clean siblings of a gate failure or a refused
  drift, and `drift` only for a schema in a run that would write nothing. A
  drifting schema beside a failed gate keeps `drift` under `warn` too.
- A merged catalog that cannot be assembled, a catalog URL or entry name
  advertised more than once or a slice that is not a catalog entry array, fails
  both modes with `CatalogMergeError` (exit `1`, after the gate and drift
  verdicts and before `StaleError`), naming every conflicting URL or name with its
  slices and every invalid slice. `build` still writes the schemas and its own
  slice; only the merged file is left as it is.
- `--force` is sugar for `--drift=open` and nothing more: beside an explicit
  `--drift` other than `open` it is a contradiction, refused before the config
  loads as `ConflictingFlagsError` at exit `64`. It logs a warning on stderr,
  before the walk, that a hosted document may be rewritten in place, which
  breaks every consumer pinned to its URL.
- `validate` answers whether THIS payload conforms to the published document it
  names. The reference is `--schema` or the payload's own `$schema`, resolved
  file-first and then against every identity a config schema derives (a target
  `$id`, a frozen version's `$id` or `url`, the catalog `url`), so CI validates an
  action's output against the committed document with no third-party tool and no
  network fetch. The payload's `$schema` self-reference is the pointer naming the
  document, not contract data: it is stripped before validating ONLY when the
  resolved document does not declare `$schema` as a root property. A document
  that DOES declare it (the `HostedSchema` pattern) validates the payload
  verbatim and enforces its own constraint on the key. Each finding carries the
  JSON pointer into the instance, the keyword, and, when the pointer resolves,
  the payload's `file`, `line` and `column`; an unresolvable pointer points at the
  nearest existing parent.
- The document `validate` reads may be Draft-07, also assumed when it declares no
  `$schema`, or 2020-12. Any other draft is refused as a `SchemaResolutionError`
  that names it. Only `validate` reads 2020-12: `check` and `build` hold a
  published document to Draft-07, the draft the kit emits.
- A bare `effected schema` or `--help` prints help and exits `0`.

### Exit codes

| code | meaning |
| ------ | -------------------------------------------------------------------------- |
| 0 | success, including drift a `build` writes under `onDrift: warn` |
| 1 | drift under `onDrift: error`, a gate failure, a missing frozen version (`FrozenVersionMissingError`), a frozen file without its derived `$id` (`FrozenVersionIdMismatchError`), a blocked merged catalog (`CatalogMergeError`), for `check` any document `build` would write (drift under `onDrift: warn`, a catalog slice or the merged catalog included), an orphaned slice or merged catalog, or an orphaned document, or for `validate` a payload that does not conform (`ValidationFailedError`, one finding per problem) |
| 2 | the run could not start: config not found (`NoConfigError`) or failed to load or validate (`SchemastoreConfigLoadError`), a `catalogDir` that is a file or cannot be listed (`CatalogDirError`), a version mismatch the run refused (`VersionMismatchError`), a schema that cannot become a document because it would not convert, carries an undeclared annotation key, nests too deeply or generates something that is not JSON (`SchemaConfigError`), or for `validate` a payload that cannot be read or parsed (`PayloadError`) or a schema reference that resolves to no readable document, or to one of an unsupported JSON Schema draft (`SchemaResolutionError`) |
| 3 | infrastructure failure (`SchemaRunError`): a file that could not be read or written, or a validation engine that could not run, for `validate` one that cannot compile the document |
| 64 | usage error: `ShowHelp` carrying parse errors, `--quiet` with `--verbose` (`ConflictingLevelError`), `--force` with an explicit non-`open` `--drift` (`ConflictingFlagsError`), a `validate` payload naming no `$schema` with no `--schema` given (`MissingSchemaRefError`), or `--wizard` on a run that is not interactive |

Exit `1` means it ran and found a problem; exit `2` means it could not run. The
MCP tools have no exit codes: the same verdicts arrive as the result's `verdict`.
A failure prints on stderr as the kit's standard report (a status line naming the
error and its message, then an `in:` trail of spans when the failure happened
inside one).

### The version-mismatch check

Before anything is generated, the engine compares the `@effected/schemastore`
version stamped on the config and on each schema's hosted identity with the
version the tool was built against. A mismatch fails `VersionMismatchError` at
exit `2`, naming both versions and how to align them. `--ignore-version-mismatch`
logs a loud warning on stderr before the walk and proceeds; the MCP tools take no flag and run anyway,
carrying the warning in the result. The reasoning and its limits are
[a Decision](../decisions/schema-version-mismatch-check.md).

## Output layout and the repository's formatter

Every file written is the library's canonical layout, tab-indented, with every
array element and object member on its own line; there is no indent or layout
option. Writes and `check` compare parsed content, so a formatter that reflows a
generated file never causes a rewrite or a stale report, but a freshly written
file is in the canonical layout and a CI job that lints after `schema build` can
fail. The wiring that closes it, and what a space-indented repository does
instead, is
[the indentation limitation](../limitations/schema-output-indentation.md); the
consumer-facing wiring lives in the `effected-tool` skill's
`schemastore/ci-gate.md` page.

## The catalog: slices and the merged file

Several `schemastore.config.ts` files may share one `outputDir`, so one catalog.
Each config therefore owns a **slice**, and the merged catalog is derived from
every slice:

- **The slice** is `<catalogDir>/<name>.json`: a bare SchemaStore catalog entry
  array of every entry the config declares, canonical JSON, content-compared and
  rewritten wholesale, so a removed schema's entry drops out of it. A config that
  declares no entry writes no slice; one still on disk is `orphaned` (stale under
  `check`, never deleted by `build`) and is still merged until it is deleted by
  hand.
- **The merged catalog** is `catalog.json` in `catalogDir`'s parent: the union of
  every `*.json` slice in `catalogDir`, sorted by entry `url` in code-unit order,
  canonical JSON, content-compared. When the running config declares entries its
  slice is **replaced by the entries it computes now**, never read from disk, so
  `check` compares against what a build would produce; when it declares none, its
  on-disk slice is merged as-is. The merge is a pure function of disk plus the
  running config's fresh entries, so whichever config builds last writes the
  identical file and `check` is green for all of them at once.
- `catalogDir` is the ownership record and the one directory listed: every
  `*.json` file directly in it is one config's slice by construction, and
  anything else there is ignored. It is listed before anything is generated:
  absent is fine, but a `catalogDir` that is a file or cannot be listed fails
  `CatalogDirError` with nothing written. The running config's own slice on disk
  is an exact `<name>.json` match; only when there is none and exactly one listed
  file case-folds to that name does the `Runner` ask the **volume** (it `stat`s
  the exact path), and a case-insensitive volume claims the file as the config's
  own, reported as `caseFoldedMatch`.
- **Two slices advertising one `url` is a conflict, and so is one entry `name`
  advertised twice.** `CatalogConflict` is the tagged union
  `{ kind: "url", url, slices } | { kind: "name", name, slices }`. A slice that
  cannot be read, is not JSON, or is not a catalog entry array (a key a catalog
  entry does not declare included) is invalid, carrying its reason. Neither is
  merged silently or dropped, because which entry a host serves would otherwise
  depend on which config built last: the merged report is `blocked`, the file is
  left as it is, and both modes fail `CatalogMergeError`. The fix is an edit to the
  configs or slices, never a rebuild.
- With no slice left but a merged file on disk, the merged catalog is
  `orphaned`: reported, never deleted.

## Reporting

`RunReport` and its neighbours are `Schema` classes in the engine; the
`--format=json` document and the MCP result are encodings of the same classes, so
they cannot drift. A run reports per schema `{ $id, path, name, version?,
change, rules, action, verdict, outcome, nextVersion?, frozen?, findings }`
(`rules` the resolved `{ annotations: { added, changed, removed }, contract }`,
`action` what they call for), the run's `drift: { onDrift, override? }` in the
JSON document (`override: { drift?, allow? }` when a flag replaced the rules),
plus `catalog: { slice?, merged? }`, `orphaned`, and the run's
`drifted`/`gateFailed`/`wrote`. A document whose content differs also carries its
line diff, the hunks and the same hunks as git-style unified text, with both sides
in the canonical layout so a space-formatted repository does not see every line
changed. A `check` or `build` that refused a write carries the generated text, so
the diff exists for a document that was not written. A document whose `change` is
`annotations` or `contract`, with both sides parsing, also carries `changes`:
`DocumentDiff.changes` from the library, run by the same walk that classified it,
one `{ path, keyword, kind, change, family? }` entry per difference (`kind`
`annotation` or `contract`, `change` `added`, `removed` or `changed`), capped at 50
with `total` counting all of them and `annotationEdits` the kinds of annotation
edit found beyond the cap too, which a per-edit rule reads. That is how a lost
`title` or `description` is named even when the rules write it without asking.

The engine's `Report` holds only `Report.json`, the `--format=json` document, and
`Report.rulesLabel`. It has no `human`, `markdown` or `warnings`: drawing a run
for a person, a log or a step summary is the CLI's, through
[the report every command of the tool shares](build-commands.md#what-a-run-prints).
The settings (terminal, plain, CI, agent), the levels and the rule that
`--quiet` with `--verbose` exits `64` are stated there; what follows is what the
schema commands put in it.[^view]

- **Header.** `effected schema build` or `check` and the config's path, with the
  time the run started everywhere but a terminal.
- **The `schemas` group** has a row per schema: its version, the change (`none`,
  `created`, `annotations`, `contract`), the outcome (`written`, `unchanged`,
  `would write`, `drift`, `held`, `gate failed`) and the document, linked on a
  terminal. A `drift` row carries what the rules call for (`needs a version
  bump, suggest 1.3`, or `refused by its rules`) and a `gate failed` row its
  count of blocking findings. A `would write`, `drift` or `gate failed` row has
  the failure mark, an `unchanged` row the skip mark, and a `held` row the
  pending mark, since it would have been written had a sibling not been refused.
- **The `catalog` group** has a row for the slice (entry count, outcome, path),
  one for the merged catalog (`<n> entries from <m> slices`) and one per
  orphaned document, each with its reason. An orphan has the failure mark under
  `check` and the success mark under `build`, which only reports it.
- **Compact** (every setting but a terminal) a group is its title with the
  unchanged rows counted (`schemas  (3 unchanged)`) and a line per other row.
- **Issues.** Each finding of a gate-failed schema (a blocking one is an error,
  an advisory one a warning, with the finding's label as its code), each refused
  drift as an error, each drift `--on-drift=warn` let through as a warning
  (`<name>: contract drift written under --on-drift=warn`, or `would write` under
  `check`), and each conflict or invalid slice of a blocked merged catalog. A CI
  log prints each once, as a workflow annotation. Findings of a schema whose gate
  passed are not printed; they are in the JSON document.
- **Hints** name the way out: `bump the version, or pass --allow=<kind>` for a
  refused drift, `fix the catalog slices named above`, `run: effected schema
  build` when a check found something a build would write, and `delete each
  orphaned output by hand` for orphans, which a build never clears.
- **Verdict.** `built <n> schemas`, `current` for a clean check, or `gate
  failed`, `drift`, `catalog blocked` or `stale`, with the wall time the CLI
  measured around the run and the counts by outcome (`2 written, 1 unchanged`),
  plus catalog documents that would write and orphans. `check` under
  `--on-drift=warn` shows a drifting schema as `would write`, with the drift
  beside it as a warning and the `run: effected schema build` hint.
- **Verbose blocks.** `--verbose` adds a `config` block (the drift preset and
  `--allow` a flag forced, or `per schema (config)`, and `on-drift`), a `rules`
  block (each schema's rules as a preset's name or spelled out, and its frozen
  versions) and a `<schema> changes` block per changed document: up to ten
  keyword changes (`removed  description  annotation  /properties/name/description`),
  then `… N more keyword changes`. A CI log shows the keyword-change blocks at
  the default level too, each folded in a log group.
- **Diffs.** On a terminal each changed document's coloured diff follows the
  rows, capped per document with a `… N more lines` tail, and whole under
  `--verbose`. Piped, and for an agent, a diff prints only under `--verbose`,
  whole. A CI log prints each whole in a collapsed `::group::diff <path>` at the
  default and verbose levels. `--quiet` prints no diff anywhere.[^lines]
- **Paths are shown relative to the working directory** and linked to where they
  are on disk. A path above it climbs at most three directories (`../../schemas/x.json`);
  further away, it is printed absolute. JSON documents keep the engine's paths.
- **The `--force` and version-mismatch warnings are not in the report.** They
  are logged on stderr when the walk starts, because a walk that then fails
  never reaches a report.
- **The live frame** is drawn for a person on a terminal at any level but quiet:
  one row per schema, pending, then running with the change the check found,
  then its settled row. Ink and React load only then, never for an agent, CI or
  piped run.
- **`validate`** has no rows. Its header names the payload, each finding is an
  error at its place in the payload (`<pointer>: <message>`, the failing keyword
  as its code, `(root)` for the document itself), and the verdict is `valid:
  conforms to <document>` or `invalid: <n> findings, does not conform to
  <reference>`, with no time. It draws no live frame and writes no step
  summary.[^validate-view]
- **JSON**: `--format=json`, which is the default under `--agent`, writes one
  document to stdout and moves the report lines to stderr, so stdout stays
  parseable. No level changes the document. The MCP result always carries the
  full diff.
- **GitHub step summary**: `GITHUB_STEP_SUMMARY` is read through Effect `Config`,
  never `process.env`. When set, `build` and `check` append markdown that is the
  same at every level: a heading, the verdict, a table per group (schema,
  version, change, outcome, document, reason), the issues, a fenced `diff` block
  per changed document, capped as the terminal caps it, and the hints. The
  append is the CLI's and never the engine's, so a read-only `schema_check` over
  MCP inside an Actions step cannot write it. A failure to write the summary is
  logged and never fatal.

## The MCP tools

`schema_check`, `schema_build` and `schema_validate` take the flags as
parameters (`config`, `drift` a preset, `allow` an array of kinds, `onDrift`,
`force`; `payload` and `schema` for
validate) and answer the same verdicts as a declared result schema. Drift,
staleness and a failed validation are ordinary results; only a config that cannot
be found or loaded, a path outside the workspace root, or a run that could not
finish is a refusal. What binds the server is the
[mcp Module](../modules/mcp.md).

[^design]: `docs/superpowers/specs/2026-11-04-effected-schema-design.md`: the command, the config import, the shared result classes, the line diff, the audiences and the version check.
[^runner]: `packages/engine/src/schema/Runner.ts`: the frozen pre-flight (existence, then declared `$id`) that runs before generation, the catalog slice and merged-catalog writes, the `orphaned` and `blocked` outcomes, and the sibling-shape probe.
[^pipeline]: `packages/schemastore/src/SchemaPipeline.ts`: `SchemaPipeline.run` and `check`, `DriftEnforcement`, and the `change`, `blocked`, `refused`, `wouldWrite`, `generated` and `existing` result fields, and the `drift: "enforce"` guard over each target's `changes` rules.
[^view]: `packages/cli/src/render/from/schema.ts`: the rows, the issues, the hints, the verbose blocks and the verdict of `build` and `check`.
[^validate-view]: `packages/cli/src/render/from/validate.ts`: the findings and the verdict of `validate`.
[^lines]: `packages/cli/src/render/Lines.ts`: what a pipe, a CI log and an agent print at each level.
