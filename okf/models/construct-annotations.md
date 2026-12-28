---
type: DataModel
title: construct-annotations.json
description: The intent-keyword sidecar the construct-index generator joins against each package's api-extractor doc model to produce one generated table per kit package.
status: stable
resource: ../../plugin/scripts/construct-annotations.json
tags:
  - dx
sources:
  - id: construct-annotations-json
    resource: ../../plugin/scripts/construct-annotations.json
  - id: generate-constructs-mts
    resource: ../../plugin/scripts/generate-constructs.mts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:36:12Z
x-okfit-integrity:
  generated:
    body: c449de51e3018670
---

# construct-annotations.json

## Overview

The [ai-plugin](../modules/ai-plugin.md)'s construct
index answers a capability being discoverable only by whoever already
knows its name: one generated table per kit package, listing every
exported construct with an agent-authored **intent** column, under
`plugin/skills/effected-packages/references/constructs/<pkg>.md`.
Each row is **construct | kind | purpose | intent keywords**, where
purpose is the TSDoc summary, mechanically extracted, and intent keywords
are the one part a human or agent authors by hand. A row is a top-level
export of an entry point, or [a member of a namespace](#namespaces).

## Data model and generator

`plugin/scripts/construct-annotations.json` is that
authored sidecar — plain JSON rather than JSONC so the generator needs no
parser dependency — keyed package → construct, holding the intent-keyword
string plus an optional `implements` field, and for a namespace an optional
`purpose`.[^construct-annotations-json]
The `implementedBy` side is never authored; the generator derives it by
inverting every `implements` link, so a cross-package contract↔
implementation pair — for example `ActionsIdentityToken` implementing
`sbom.IdentityToken` — renders as an explicit row in both packages' files.

The generator, `plugin/scripts/generate-constructs.mts`, is
**dependency-free**: run with bare Node, it parses each package's
api-extractor doc model as plain JSON rather than through
`@microsoft/api-extractor-model`, which is only in the tree transitively
and would need a new devDependency.[^generate-constructs-mts] Its CLI is
`generate` / `check [--require-intent]`, each taking `--only <pkg,...>`
(directory or npm names), exiting 0 (ok), 1 (annotation problems, a duplicate export name or a
usage error), 2 (missing doc models) or 3 (stale doc models).

A `check` that exits 2 or 3 has still judged the packages whose models are
current. It names every package with a missing or stale model, skips those,
and reports the annotation problems and duplicate export names of the rest.
The model code wins over the annotation code, and 2 wins over 3, so exit 1
from a `check` that ran means annotation problems or duplicate names alone,
with every model it read current. Read the output of a 2 or 3 for annotation problems as well. An
`implements` link into a skipped package is not resolved until that package is
rebuilt. `generate` differs: on a missing or stale model it writes nothing.

`check` also fails on an export name two or more packages ship, whatever
mix of Class, Variable, Function, Enum, Interface and TypeAlias they ship it
as, and prints each package's kinds.
`ALLOWED_DUPLICATES` in the generator lists the deliberate ones, each with a
reason and exactly the packages it covers, so a further package taking the
name is reported again. Most are the `plugin` carrier re-exporting
`schemastore`'s declarations. Unlike the intent rule below, this check makes
no exception for types. Only a run without `--only` compares the whole kit.

`--only` confines a run to the named packages: `generate` reads and
rewrites only their tables, leaving every other committed table
byte-identical, and `check` validates only their annotations plus the
models their `implements` links target. Without it every package's model
is read, so a stale local build of an unrelated package would silently
rewrite its table (effected#839).

Every model a run reads is guarded for freshness: if any file under the
package's `src/` is newer than its `.api.json`, the run exits 3 naming the
package, both timestamps and the `pnpm build --filter` command. The
signal is file mtime, not the `generatedAt` in `issues.json`: a turbo
cache restore replays `generatedAt` verbatim, so a fresh CI checkout
restored from the remote cache would call every model stale, while the
restore rewrites the model and gives it a current mtime. Two blind spots
remain. A cache hit whose outputs are already on disk rewrites nothing, so
a source file touched without changing reads as stale until `pnpm build
--force` rebuilds it: loud, never a wrong table. And a model built by an
older toolchain from unchanged source passes the guard, which is why
`--only` exists.

The canonical doc-model input is the package build output,
`packages/<dir>/dist/prod/npm/meta/<dir>.api.json`, produced by `pnpm
build --filter @effected/<dir>` — authoritative on exports, carrying
kind, release tag and TSDoc. The gitignored copies under
`website/lib/models/` are secondary artifacts the generator does not
read, since among other things they can carry stale directories for
packages that no longer exist. The generator enumerates packages by
reading the `packages/` directory on disk — subdirectories containing a
`package.json` — never from a models directory, skipping any package whose
`exports` map holds nothing but `./package.json` (a bin-only package, which
has no import surface and so can never grow a doc model). Rendering is
deterministic: facts from the doc model joined with the annotations.

## Namespaces

A module an index exports as a namespace, `export * as File from "./File.js"`,
gets a row of its own and one row per member, named with a dot: `File`, then
`File.read`. A namespace written with the `namespace` keyword gets member rows
only when it holds a value; one that holds types alone is a single row.

- **An annotation key and an `implements` target take the dotted name.** The
  target splits at its first dot, so `git.File.read` is the member `File.read`
  of the package `git`.
- **A namespace's purpose is its module's `@packageDocumentation` summary,**
  else the comment on the export in the index, else the annotation's `purpose`
  field. That field is for a namespace alone: on any other construct it is a
  `misplaced purpose` failure, with or without `--require-intent`.
- **A member's purpose is its own TSDoc summary.** A nested namespace gets a
  member row, and its own members get none.
- **The duplicate-name check compares the namespace, not its members,** so two
  modules can each have a `make`.
- **A name API Extractor suffixed for a global prints as it is exported:** the
  model's `File_2` is `File`, unless the source exports the suffixed name.

## Coverage bar

Class, Function and Variable entries **require** an intent annotation —
a missing one is a `check --require-intent` failure naming the
construct. Interface and TypeAlias rows ride on their TSDoc summary
alone, and annotating them is optional. A namespace that holds a value
requires one intent, for the namespace; its members require none. A
namespace with member rows, and each of those members, must also have a
purpose, or the check fails `missing purpose`, naming it. The rationale is that every
documented discoverability miss on record was a value-level capability.

## Enforcement

Two files pin the index. `plugin/__test__/construct-index.bats` holds
fixture tests for the generator, pinning the staleness guard and `--only`
with positive and negative controls; it needs no build.
`plugin/__test__/construct-index-repo.bats` holds the repo drift test,
which regenerates the committed index into a temp dir and diffs it against
the committed one, and the strict `check --require-intent` test. Its
`setup_file()` hook self-provisions missing or stale doc models by running
`pnpm build`, triggered by the generator's exit code 2 or 3. Under CI it
runs only through `pnpm ci:construct-index`, which builds first and sets
`EFFECTED_CONSTRUCT_INDEX_JOB`, in the Construct Index lane on the release
pull request or a `deep-tests.yml` dispatch; the Silk
workflow's shell-test step skips it, because there the full build sat on
the critical path.

The generator writes only the pluginfinity source. pluginfinity copies
the tables into `plugin/builds/claude/` and `plugin/builds/copilot/`, so
a regeneration is complete only after `pnpm build --filter
@effected/ai-plugins`. The pre-push gate, `plugin/scripts/check-construct-index.sh`,
checks three things when a pushed range touches an index input: the
annotations, the committed tables against a fresh regeneration, and the
committed builds against their source via `pluginfinity build --check`.

## Maintenance

A project-level skill, `.claude/skills/constructs`, documents the
build → check → annotate → regenerate loop. A pull request adding an
export gets a one-row increment, prompted by the failing check.

## Accepted trade-off

The doc-model input adds a build dependency to the check, where a
grep-over-`src` approach would have none — accepted because turbo caching
makes builds cheap, and the doc model eliminates the source-parsing
fragility class and provides TSDoc for free.

## What breaks if an entry is wrong

A missing `intent` on a Class, Function or Variable construct fails
`check --require-intent` by name. A key naming nothing exported, a dotted one
included, fails `check` as `stale annotation`. A stale or wrong `implements` link
produces a misleading cross-reference in the generated table on both
sides of the pair — the contract side and the implementation side — since
the `implementedBy` inverse is derived rather than independently
checked.

[^construct-annotations-json]: `plugin/scripts/construct-annotations.json` —
    package → construct keyed intent strings, with optional `implements`
    and `purpose` fields per entry.
[^generate-constructs-mts]: `plugin/scripts/generate-constructs.mts` —
    the dependency-free generator, CLI `generate` / `check [--require-intent]`
    with `--only <pkg,...>` and the exit-3 staleness guard.
