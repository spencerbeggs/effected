# The CI gate

`effected schema check` is the identical walk to `build` with no writes: it
reports what a build would do under the same flags and exits under the same
conditions — plus one more: it exits `1` whenever a build would write
anything, because a committed document that differs from what the config
generates (or is missing) is stale. That makes it the CI gate — a repository
with three broken documents learns all three in one run — and it replaces
the drift test every generator script used to carry.

## Scripts and turbo

```json
{
  "scripts": {
    "schema:build": "effected schema build lib/scripts/schemastore.config.ts",
    "schema:check": "effected schema check lib/scripts/schemastore.config.ts"
  }
}
```

The config path is the positional argument. Without one the command
discovers a `schemastore.config.*` by walking **upward** from the working
directory, so bare `effected schema build` / `effected schema check` find a config
only in the working directory or one of its ancestors — never one under
`lib/scripts/`. A GitHub
Action repository keeps `src/` for action source alone, so its config lives
at `lib/scripts/schemastore.config.ts` and both scripts name that path, as
above; the bare commands suit a library package whose config sits at its own
root. In a turbo pipeline, make `build` depend on `schema:build` so the committed
documents are regenerated before anything bundles against them, and declare
the generated files as `schema:build`'s outputs:

```json
{
  "tasks": {
    "schema:build": { "outputs": ["schemas/**"] },
    "build": { "dependsOn": ["schema:build", "^build"] }
  }
}
```

Locally, `schema:build` regenerates and you commit the result; in CI,
`schema:check` proves the committed documents match the schemas. A `check`
that reports `would write` means someone changed a schema and did not run
the build; it fails with ``N document(s) are stale; run `effected schema build` and commit the result.`` at exit `1`. An orphaned output (a catalog slice no schema declares, a merged catalog with no slice left, a document an `appendVersion` or `layout` rename left behind) fails the same way, but its line reads `N orphaned output(s) must be deleted by hand; build never will.` — a build does not clear it.

## Make the formatter agree with the writer

The CLI writes every document and catalog in one canonical layout: tab
indentation, every array element and object member on its own line. Biome's
JSON default (`expand: "auto"`) keeps those objects expanded but collapses
any array that fits the line width — `"required": ["name", "version"]`, a
`fileMatch` list, a short `enum` — so a CI job that runs `lint` after
`schema:build` fails on any document the build just rewrote. lint-staged
hides it locally, because it reformats the file at commit. Under a tab-indented
preset the indent is not the difference, even when a diff reads that way: every
changed line is a short array that Biome packed onto one line.

`check` is not the problem: it compares parsed content, so a file your
formatter reflowed never reads as drift and is never rewritten for that
alone. Only the layout of a freshly written file disagrees. The same rule
means a committed document in another layout is not rewritten when you add
the override below: reformat it once by hand.

Scope `expand: "always"` to the generated files in `biome.json`. Under it,
with a tab indent (silk's preset and Biome's default), Biome's output is
byte-identical to what the CLI writes, so nothing is reformatted and the
files stay linted:

```json
{
  "overrides": [
    {
      "includes": ["schemas/**/*.json", "catalog.json"],
      "json": { "formatter": { "expand": "always" } }
    }
  ]
}
```

Match `includes` to your `outputDir` and catalog location. Do not reach for
Biome-ignoring the folder instead; that drops lint coverage to fix a layout
mismatch the override removes.

The CLI has no indent option, so a repository that formats JSON with spaces
cannot make the two agree. There, format after the build instead —
`"schema:build": "effected schema build && biome format --write schemas"` — and
`check` stays green because it compares content, not bytes.

## Commands and flags

```text
effected schema build [config] [--drift=open|semantic|strict] [--allow=annotations|contract]... [--on-drift=error|warn] [--force] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
effected schema check [config] [--drift=open|semantic|strict] [--allow=annotations|contract]... [--on-drift=error|warn] [--force] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
effected schema validate <payload.json> [config] [--schema <path|$id|url>] [--format=human|json] [--quiet|--verbose] [--ignore-version-mismatch]
```

- `--drift`, `--allow` and `--on-drift` are separate overrides: `--drift`
  replaces every schema's own rules with a preset for one run, `--allow`
  (repeatable) sets every action of one kind (`annotations` or `contract`)
  to `write` over `--drift` or each schema's own rules, and `--on-drift`
  replaces the config's top-level `onDrift`. The report's `drift` block
  carries the effective `onDrift` always, and `override: { drift?, allow? }`
  only when a flag replaced or widened the rules — its absence means each
  schema kept its own rules.
- `--force` is sugar for `--drift=open`; beside an explicit `--drift` other
  than `open` it is a usage error (exit `64`).
- `--format=json` emits one JSON document on stdout and moves human text to
  stderr, in ASCII for an agent, so stdout stays parseable. Without
  `--format`, an `--agent` run defaults to JSON and everyone else gets human
  text.
- `--quiet` prints the errors, a count of the other warnings, the first
  error and the verdict line. `--verbose` adds the resolved drift config,
  each schema's rules and each changed document's whole diff. Both together
  are a usage error (exit `64`). Neither changes the exit code or the JSON
  document.
- The human text follows the audience: a terminal gets rows with a live
  frame, colour and links; a pipe gets compact plain lines; a CI log gets
  compact lines, `::group::` blocks, annotations and the step summary.
- Every report ends with one verdict line, such as
  `✓ current in 12ms: 3 unchanged`,
  `✗ stale in 12ms: 1 would write, 2 catalog documents would write`,
  `✓ valid: conforms to schemas/x.json` or
  `✗ invalid: 1 finding, does not conform to <$id>`. Gate on the exit code
  or parse the JSON document, never on this text.
- A changed document's line diff prints under `--verbose` in a pipe, is
  grouped in a CI log at every level and is shown capped on a terminal; the
  JSON report carries the same change as `diff.hunks` and `diff.unified`.
- `--ignore-version-mismatch` is covered in the section below.
- A bare `effected schema` or `--help` prints help and exits `0`.
- Run next to a config, or pass its path as the positional argument; no
  config found is exit `2`.

## Validating a payload

`effected schema validate <payload.json>` checks one JSON payload against a
published document (`--schema` names it by path, `$id` or URL; omitted, the
payload's own `$schema` decides). Each finding carries
`location: { file, line, column }`, one-based, pointing at the offending value
in the payload; `location` is present whenever the payload parses. A payload
that does not conform exits `1`. The document may be Draft-07, also assumed when
it declares no `$schema`, or 2020-12; any other draft exits `2` with a message
naming it.

## When the tool and the library disagree

The tool carries its own `@effected/schemastore`, built into
`@effected/plugin`, and stamps a version on every value the config builds.
A value built from `@effected/plugin`'s exports always carries the tool's
version. A value from the repository's own `@effected/schemastore`, such as a
`HostedSchema` the application also reads at runtime, carries that copy's
version, and when it differs the CLI fails with exit `2` naming both
versions and `@effected/plugin` as the remedy. Only a stamped value is
compared: one with no stamp, from a copy of `@effected/schemastore` too old
to stamp its values, passes without a message. Import the config's values
from `@effected/plugin`, or keep the repository's copy on `catalog:effected`
and upgrade it together with `@effected/plugin`: a partial upgrade can leave
the two at different versions even on one catalog, so after an upgrade check
that the installed `@effected/schemastore` resolves to the version the
mismatch message names for the tool. `--ignore-version-mismatch`
runs on anyway with a warning, for a deliberate one-off. The MCP tools never
refuse for it: they run and put a `versionMismatch` warning in the result.

## The MCP tools

An agent working in the repository can call `schema_check` and
`schema_validate` (read-only) and `schema_build` (writes) instead of shelling
out. They take the same `config`, `drift` (a preset), `allow` (an array of
`"annotations"` and `"contract"`), `onDrift` and `force` parameters.
Their result is not the CLI's `--format=json` document: the MCP `report` is the
`RunReport` class encoding (`onDrift` and `override` flat; `frozen`, `conflicts`
and `invalid` always present), while the CLI document nests
`drift: { onDrift, override? }` and omits empty arrays. `RunReport.Json` decodes
the CLI document into the class.

- Drift and staleness are ordinary results carrying the verdict and each
  changed document's diff. Only a config that fails to load or a broken
  engine is a tool error.
- A path the caller passes is confined to the workspace root, and config
  discovery stops there. A config's own `outputDir` and catalog paths are not
  confined; the config is code the repository already trusts.
- A long-running server holds what it imported. A `.ts`, `.mts`, untyped
  `.js` or `.json` config reloads on every call. A `.mjs`, `.cjs` or
  `.js` config under `"type": "module"`, and the built output of a sibling
  package the config imports, need a server restart to pick up an edit.

## Exit codes

| code | meaning |
| --- | --- |
| `0` | success, including drift a `build` writes under `--on-drift=warn` |
| `1` | drift under `--on-drift=error` (including, with no `drift` stated, a contract change to an unversioned or prerelease schema, which the default `semantic` rules refuse), a gate failure (lint warning, ajv strict finding), a missing frozen version (`FrozenVersionMissingError`), a merged catalog blocked by a `url` or `name` advertised twice or an invalid slice (`CatalogMergeError`), or — for `check` — any document `build` would write (a drifted one under `--on-drift=warn`, the slice and merged catalog included) or an orphaned output (a catalog slice no schema declares, a merged catalog with no slice left, a document an `appendVersion` or `layout` rename left behind) |
| `2` | config not found, failed to load, failed `defineConfig` validation (a leftover `published` key or `drift: "allow"` among them), or a `catalogDir` that is a file or cannot be listed (`CatalogDirError`, before anything is written) |
| `3` | infrastructure failure |
| `64` | usage error (an unknown flag, a bad literal, `--force` beside a `--drift` other than `open`, `--quiet` beside `--verbose`, or `--wizard` on a run that is not interactive: the kit's prompt-gated flag is left out of help and rejected there) |

The failure itself is written to stderr as the kit's standard
`@effected/cli-kit` report: a status line naming the error and its message
(`✗ DriftError: 1 schema(s) changed in a way their rules do not let write; nothing was written.`), the
message's further lines (one per schema, `needs a version bump → suggest 1.3` or
`is refused by its rules`, then the ways out), and, when the failure happened inside a span, an
`in: …` line naming the command's own spans
(the kit's are left out). It is painted for a person at a terminal, plain
for an agent, and a GitHub Actions log line under Actions. Match on the exit
code and on the error's text, not on the line's first characters.

A gate failure exits `1` under either `--on-drift` value and is not
overridable by `--force`, `--allow` or the rules. When both a gate failure and drift occur, the gate
failure is what the run reports as its error.

Before anything is generated, every schema's frozen versions (every label
in `versions` other than `current`) is checked for existence: a schema
that advertises a label with no file on disk fails typed with
`FrozenVersionMissingError` and nothing is written for ANY schema — exit
`1`, reported before the gate or drift walk even runs. This is the guard
against a catalog that points a frozen label at a 404; it fires on a
config whose frozen file was deleted or never committed, not on a normal
drift or gate finding.

## The JSON report

`--format=json` writes one object with stable key order:

```json
{
  "mode": "check",
  "configPath": "/abs/path/schemastore.config.ts",
  "drift": { "onDrift": "error" },
  "schemas": [
    {
      "$id": "https://…/my-tool-1.2.json",
      "path": "/abs/path/schemas/my-tool-1.2.json",
      "name": "my-tool",
      "version": "1.2",
      "change": "contract",
      "rules": {
        "annotations": { "added": "write", "changed": "write", "removed": "write" },
        "contract": "bump"
      },
      "action": "bump",
      "verdict": "drift",
      "outcome": "drift",
      "nextVersion": "1.3",
      "findings": [],
      "changes": {
        "entries": [
          { "path": "/properties/name", "keyword": "type", "kind": "contract", "change": "changed" }
        ],
        "total": 1,
        "annotationEdits": []
      }
    }
  ],
  "catalog": {
    "slice": { "path": "/abs/path/schemas/catalogs/my-tool.json", "entries": 1, "outcome": "held" },
    "merged": {
      "path": "/abs/path/schemas/catalog.json",
      "entries": 3,
      "outcome": "held",
      "slices": ["/abs/path/schemas/catalogs/my-tool.json", "/abs/path/schemas/catalogs/other.json"]
    }
  },
  "drifted": true,
  "gateFailed": false,
  "wrote": false
}
```

- `drift` — `{ onDrift, override? }`, never `source`. `onDrift` is always
  present; `override` (`{ drift?, allow? }`) appears only when `--drift`,
  `--allow` or `--force` replaced or widened every schema's own rules for
  this run.
- `change` — `none` | `created` | `annotations` | `contract`.
- `rules` — the resolved rules the schema was held to,
  `{ annotations: { added, changed, removed }, contract }`: its own `drift`
  over the config's, or a flag's override over every schema.
- `action` — `write` | `bump` | `refuse`, what the rules call for. A `bump`
  on a schema with no pinned version is reported as `refuse`.
- `verdict` — `write` | `drift`; `drift` exactly when `action` is not
  `write`. A schema written under `--on-drift=warn` keeps `drift`, and so
  does one `check` reports as `would-write` there.
- `outcome` — `written` | `unchanged` | `would-write` | `drift` | `held` |
  `gate-failed`. Under `--on-drift=warn`, `check` reports a drifted document
  a build would write as `would-write`, and the run's verdict is `stale` at
  exit `1`. `outcome` is the authoritative "was/would the file be
  touched" answer; never infer it from `change`.
- `nextVersion` — present when `action` is `bump`, and for any `contract`
  change on a PINNED (non-prerelease) versioned schema even where the rules
  write it. An unversioned or prerelease schema has nothing to suggest.
- `changes` — present when `change` is `annotations` or `contract` and both
  documents parse: `DocumentDiff.changes`'s keyword list, one
  `{ path, keyword, kind, change, family? }` entry per difference, capped at
  50, with `total` counting all of them and `annotationEdits` every kind of
  annotation edit found. The human report lists up to ten in the schema's `changes` block.
- `frozen` — present, and non-empty, only when the schema declares
  `versions` besides `current`: the other advertised labels the run
  verified exist on disk.
- `findings` — every finding, blocking or not: `source`, `severity`,
  optional `check`, `path`, `message`.
- `catalog` — optional `{ slice?, merged? }`, never one entry per schema.
  `slice` is `{ path, entries, outcome, caseFoldedMatch? }` for this config's
  `<catalogDir>/<name>.json`, present when a schema declares a `catalog`
  block or the slice still sits on disk without one; outcomes are
  `written` | `unchanged` | `would-write` | `held` | `orphaned`. `merged`
  is `{ path, entries, outcome, slices, conflicts?, invalid? }` for the
  merged `catalog.json`; its outcomes add `blocked` (a `url` or `name`
  advertised more than once, listed in `conflicts` as
  `{ kind: "url", url, slices }` or `{ kind: "name", name, slices }` —
  urls first, each kind sorted by value — or a slice that
  cannot be used, listed in `invalid` as `{ path, reason }` — the reason
  is `unreadable: …`, `not JSON`, or the decode issue itself, e.g.
  `Expected no excess property at [0]["extra"]` for an entry carrying a
  key outside `CatalogEntry`).
- `orphaned` — optional `string[]`: the documents left at a sibling shape of
  a derived path that nothing claims; `build` never deletes them.

## The GitHub step summary

When `GITHUB_STEP_SUMMARY` is set, each command appends a heading, the
verdict line, a `schemas` table (schema · version · change · outcome ·
path · reason), a `catalog` table (a slice row, a merged row and each
orphaned document), the issue lines (the conflicts and invalid slices of a
blocked merge among them) and each changed document's diff. It is the same
under `--quiet` and `--verbose`. It is
read through Effect `Config`, so an empty value counts as unset. A failure to
write the summary is logged and never fatal. Nothing in the consumer has to
opt in; a `schema:check` step on a GitHub runner gets the table for free.

## The dependency-bump posture

An automated dependency-bump workflow (an `effect` advance that changes what
`toJsonSchemaDocument` emits, say) should run `effected schema build
--on-drift=warn`: the bump lands, the drifting schema is rewritten, exit code
is `0`, and the report and the step summary carry one warning per drifting
schema. A human then reads the warning and decides whether the change
warrants a version bump. Under the default `--on-drift=error` the same
workflow would fail with nothing written, which is right for a hand-run build
and wrong for a bot.

## Local versus CI

- Locally: `pnpm schema:build`, read the rows, commit what changed. A
  `drift` row that says `needs a version bump` means bump the version in the config
  and build again; one that says `refused by its rules` means pin a version or
  change the schema's `drift` rules.
- In CI: `pnpm schema:check`; a non-zero exit fails the job. Read the
  human output in the job log or the step summary; parse `--format=json`
  from stdout only when a later step needs the data.
- Both run on the consumer's own `effect` and `@effected/schemastore`
  instances through `jiti`, so a config that type-checks in the editor loads
  the same way in the CLI.
