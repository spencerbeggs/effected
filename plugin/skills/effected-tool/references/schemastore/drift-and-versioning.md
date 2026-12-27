# Drift and versioning

The library classifies every target's change against the file on disk as
`none`, `created`, `annotations` (documentation-only keywords) or `contract`
(anything a validator asserts or a generic tool writes into an instance).
Each schema's **drift rules** then say what a build does with that change.
`none` and `created` always write.

## The drift rules

A schema's rules hold one action for a contract change and one for each kind
of annotation edit — `added`, `changed` or `removed`, read from the change's
keyword list. Each action is one of:

- `write` — rewrite the document in place.
- `bump` — refuse, and suggest the next version label; moving the schema to
  that label (a new file) clears it. A schema with no pinned version
  (unversioned, or a prerelease label) has nothing to bump, so `bump` acts as
  `refuse` there.
- `refuse` — refuse with no suggestion; only `--allow` or `--force` writes it.

The strictest action any part of the change calls for wins: a change that
removes a `description` and changes a `type` reads both the `removed` rule and
the `contract` rule. `drift` names a preset or spells the rules out:

| `drift` | annotation edit | contract change |
| --- | --- | --- |
| `"open"` | write | write |
| `"semantic"` (the default) | write | bump |
| `"strict"` | bump | bump |
| `{ annotations: { removed: "refuse" } }` | added, changed write; removed refuse | bump |

```ts
schemas: {
  tool: {
    schema: ToolConfig,
    versions: ["1.0"],
    // `annotations` is one action for every edit, or one per edit;
    // a field left out keeps the config's own rules.
    drift: { annotations: { removed: "refuse" }, contract: "bump" },
  },
},
```

A top-level `drift` is the default for every schema; a schema's own `drift`
resolves over it field by field, so a schema that spells only `contract`
keeps the config's annotation rules. Left out everywhere, the rules are
`"semantic"`.

Two rules are fixed and never relitigated per call site:

1. **With no `drift`, an unversioned or prerelease schema's contract change is
   refused.** `"semantic"` asks for a bump, and there is no label to bump, so
   `check` and `build` exit `1` under `onDrift: error`. Say `drift: "open"` on
   a schema you are still iterating on.
2. **Gate failures are not drift.** A lint warning or an ajv strict-mode
   finding fails both commands regardless of `onDrift`, the rules, `--allow`
   and `--force`. A document the editors cannot load has no warn-and-write
   mode.

`DriftPolicy.decide({ change, version?, annotationEdits? }, rules)` is the pure
decision behind the table, answering `{ action, nextVersion? }`;
`DriftPolicy.classify` answers `"write"` or `"drift"` from it, and
`DriftPolicy.rules(tolerance)` resolves a preset or partial rules into a
`ChangeRules`. `SchemaPipeline`'s `drift: "enforce"` guard
reads the same decision, so a program driving the library and the
`effected schema` command hold a document to one policy.

### The `published` key is gone

A `published` key — `true` or `false` — fails `defineConfig`, so the command
exits `2` with `SchemastoreConfigLoadError`, naming `drift` and its presets. The renamed
`drift: "allow"` fails the same way, naming `"open"`. To migrate:

- `published: false`, or no `published` on a schema that should keep
  rewriting freely → `drift: "open"`.
- `published: true` under the default policy → delete the key.
- `drift: "allow"` → `drift: "open"`.

## The lifecycle: iterate open, host semantic, freeze a new label to change the contract

A schema entry's `versions` names every label the catalog advertises;
`current` (default: the newest) is the ONE label `effected schema build`
generates — every other label is a **frozen** file the CLI verifies still
exists on disk but never regenerates:

1. **Iterate on `current` under `drift: "open"`.** Every change, contract
   included, rewrites the file in place; there is nothing yet for a consumer
   to pin against.
2. **Switch to `"semantic"` (delete the `drift` key) the day someone depends
   on the URL** — the catalog entry is accepted upstream, or a consumer's
   `$ref` points at it. From that day annotations still write, and a contract
   change needs a bump.
3. **Guard descriptions if you want them guarded.** `drift: { annotations: {
   removed: "refuse" } }` keeps rewording free but refuses a lost `title` or
   `description`; `"strict"` makes every edit, annotations included, a bump.
4. **To change the contract of a hosted schema, append a new label to
   `versions` and make it `current`** — never edit the hosted file in place.
   The OLD label freezes exactly as it was on disk: it stays advertised in the
   catalog and verified by the CLI, but is never regenerated again.
5. **The build refuses to advertise a frozen label with nothing on disk.**
   Before anything is generated, the CLI checks every schema's frozen
   versions for existence; a schema whose `versions` names a label with no
   file fails typed with `FrozenVersionMissingError` and nothing is written
   for ANY schema (exit `1`) — a catalog must never point a frozen label at
   a 404.

## What drift does — `onDrift`

- `error` (default) — **nothing is written for any schema**, catalog entries
  included; exit `1`. A partial write would leave a repository half-bumped.
  The `DriftError` message names each drifting schema worded by its action
  (`needs a version bump → suggest 1.3`, or `is refused by its rules`), then
  the ways out: bump the marked versions in the config, change the schema's
  drift rules, or re-run with `--allow=<kind>` or `--force`.
- `warn` — write anyway, exit `0`, one `warn` line per drifting schema in
  the report. This is the posture for an automated dependency-bump workflow,
  where the bump should land and the summary should shout. `check` writes
  nothing: it reports the drifting schema as `would-write`, and its verdict
  is `stale` at exit `1`.

## Reading the report

The report is a `schemas` group with one row per schema, a `catalog` group,
the issue lines, a `first error:` line, the hints and one verdict line:

```text
schemas
  ✗ basic  1.0  contract  drift  schemas/basic-1.0.json  needs a version bump, suggest 1.1
error  schemas/basic-1.0.json  basic: contract change at 1.0, needs a version bump, suggest 1.1
first error: schemas/basic-1.0.json  basic: contract change at 1.0, needs a version bump, suggest 1.1
bump the version, or pass --allow=contract
✗ drift in 12ms: 1 drift
```

A row is the schema's name, its version, the change, the outcome, the
document's path relative to the working directory and, for a `drift` or a
`gate failed` row, the reason. Unchanged rows are counted in the group's
title, `schemas  (3 unchanged)`. The outcomes:

- `written` / `unchanged` — a build that wrote.
- `would write` — `check`: a build would touch the file.
- `drift`, with `needs a version bump, suggest 1.3` — the rules call for a
  bump.
- `drift`, with `refused by its rules` — the rules refuse it, or ask for a
  bump the schema has no pinned label to take.
- `held` — this schema was clean, but a sibling refused the run, so nothing
  was (or, under `check`, would be) written. Fix the sibling.
- `gate failed`, with the count of blocking findings — each finding is an
  issue line below.

The `catalog` group has a `slice` row, a `merged` row and one `orphaned` row
per document nothing claims. A hint names the way out: `bump the version, or
pass --allow=contract`, `run: effected schema build`, `delete each orphaned
output by hand` or `fix the catalog slices named above`. The verdict is
`✓ built 2 schemas in …`, `✓ current in …`, `✗ drift in …`, `✗ stale in …`,
`✗ gate failed in …` or `✗ catalog blocked in …`, followed by the count of
each outcome.

`--quiet` prints the issue lines, the `first error:` line, the hints and the
verdict. `--verbose` adds a `config` block (the drift override and
`on-drift`), a `rules` block with each schema's rules as a preset's name
(`semantic`) or spelled out (`annotations added write, changed write, removed
refuse; contract bump`) beside its frozen versions, and each changed
document's whole diff.

`check` reports exactly what `build` would do under the same flags and exits
under the same conditions — including `held`. It is one predicate over one
walk, not a second code path, which is why it can stand in for a drift test.

### Which keywords changed

A `<name> changes` block lists up to ten keyword-level changes of a changed
document, then `… N more keyword changes`. It prints under `--verbose`, and a
CI log shows it at every level:

```text
tool changes
  removed  description  annotation  /properties/name/description
```

The list is `DocumentDiff.changes(existing, next)` from the library, run by
the same walk that classified the change: one `{ path, keyword, kind, change,
family? }` entry per difference (`kind` `annotation` or `contract`; `change`
`added`, `removed` or `changed`; `family` for a declared non-standard
keyword), capped at 50 with `total` counting all of them, and
`annotationEdits` naming every kind of annotation edit found, past the cap
too — which is what a per-edit annotation rule reads. The JSON report and the
MCP result carry it as each schema's `changes` when the change is
`annotations` or `contract` and both documents parse. That is how a lost
`title` or `description` is named even when the rules write it without
asking. `DocumentDiff.changesOfText` runs the same walk over two documents'
JSON text and answers `Option.none()` when either side does not parse.

## Overriding the rules for one run

- `--drift=<open|semantic|strict>` replaces every schema's own rules with a
  preset.
- `--allow=annotations` / `--allow=contract` (repeatable) set every action of
  that kind to `write`, over `--drift` or each schema's own rules.
- `--force` is `--drift=open`; beside an explicit `--drift` other than `open`
  it is a usage error (exit `64`). The CLI logs a warning that a hosted
  document may be rewritten in place, which breaks every consumer pinned to
  its URL.

Their legitimate uses are seeing what a dependency bump did to a document
before deciding whether it warrants a bump, and repairing a hosted file whose
on-disk text no longer parses (the library classifies unparseable text as a
contract change so it stays regenerable). Bumping the version is the answer to
a contract change; forcing is not.

## The version grammar

A label is one to three dot-separated numeric components — `major`,
`major.minor` or `major.minor.patch` — with an optional SemVer prerelease
(`1.3.0-beta.1`). Build metadata (`+build`) is rejected: it is hostile in a
URL and SemVer precedence ignores it, so two labels differing only in build
would both claim to be latest. Surrounding whitespace and a leading `v` are
rejected too.

The label is preserved **verbatim** — it is the file name
(`<name>-<version>.json`) and the URL — and missing components read as `0`
only for ordering, so `1`, `1.0` and `1.0.0` are one version. SchemaStore's
own corpus is mostly two-part, and all three spellings are available.

Bare-major labels carry one cosmetic cost: an integer-like object key
enumerates ahead of every dotted key in JavaScript regardless of insertion
order, so a catalog entry's `versions` map serializes `"2"` before `"1.5"`.
SchemaStore reads that map by key, not by position; nothing is broken.

## What `next` suggests

`SchemaVersioning.next(version, change)` is pure and total with three arms:

- a non-`contract` change → the same label (nothing to break);
- a prerelease label → the same label (it already declares instability);
- otherwise → a **minor** bump that preserves the component count
  (`1.2` → `1.3`, `1.2.3` → `1.3.0`). A one-component label has no minor
  axis, so it bumps **major**: `1` → `2`.

It suggests minor because the differ cannot tell an added optional property
from a removed required one — every contract change reads as a change, not
as breaking or additive. The suggestion's job is to be strictly greater and
conspicuous. **Bump major by hand when you know the change is breaking.** It
never mints a prerelease from a stable label.

`isPinned` — a label with no prerelease — is the one predicate both the
library's contract guard and `next` read, so a caller can never be refused a
write and told to keep the same label.

## Bumping

To cut a new version of a hosted document: append the new label to
`versions` and set it as `current` in the config; `$id` and `path` for the
new label derive automatically, and the OLD label's file stays on disk,
frozen. Run `schema:build`. The catalog entry's `versions` map picks up the
new label on the same run because it is derived from the schema's own
`versions`. Two labels that compare equal under `SchemaVersioning.Order`
are rejected by `defineConfig` as one version spelled twice.
