# @effected/cli

The `effected` command: a front end of the `effected` tool, on `effect/cli` and
`@effected/cli-kit`. An application package, not a library. A consumer installs
`@effected/plugin`, not this package. (The CLI presentation library is
`@effected/cli-kit`.)

## Import

```ts
import { CLI_VERSION, main, makeRootCommand, run } from "@effected/cli";
import { main } from "@effected/cli/main";
```

## Core API

- **`makeRootCommand(deps)`** — builds the `effected` command tree from its
  dependencies (`SchemaCommandDeps`); there is no `rootCommand` constant.
  `--version`, `--help` and the `schema`, `package` and `action` subcommands.
- **`main(options?)`** — runs the program on the Node services and owns the
  process. `options.distribution` names the carrier the bin was installed
  through; `--version` then ends with `via <name> <version>`.
- **`run(...)`** — the same program over a platform layer you supply, so a test
  drives it in-process (over `@effected/memfs`) without spawning.
- **`CLI_VERSION`** — this package's own version, replaced at build.

The `effected` bin is declared here and again by `@effected/plugin`, which
passes its own `distribution`. Shared logic belongs in `@effected/engine`.

## `effected schema`

```text
effected schema build [config] [--drift=open|semantic|strict] [--allow=annotations|contract]... [--on-drift=error|warn] [--force] [--format=human|json] [--ignore-version-mismatch]
effected schema check [config] [same flags]
effected schema validate <payload.json> [config] [--schema <path|$id|url>] [--format=human|json] [--ignore-version-mismatch]
```

Run next to a `schemastore.config.{ts,mts,js,mjs}` (found by walking upward) or
pass its path; none found is exit `2`. The config default-exports
`defineSchemastore(...)` from `@effected/plugin`.

- **`build`** generates, gates (structural lint plus ajv strict mode), applies
  each schema's drift rules and writes what passes. A gate failure, or drift under
  `onDrift: "error"`, writes nothing.
- **`check`** is the same walk with no writes and the CI gate: it also exits `1`
  when a build would write anything or an orphaned output sits on disk. A
  person sees a coloured line diff of each changed document; the JSON report
  carries `diff.hunks` and `diff.unified`.
- **`validate`** checks a payload against the document it names. Each finding
  has `location: { file, line, column }`, one-based, from the payload text.
- **`--format`** defaults to JSON under `--agent` and to human text otherwise;
  JSON writes one document to stdout and human text moves to stderr.
- **`--drift=<preset>`** replaces every schema's own rules for one run;
  **`--allow=annotations|contract`** (repeatable) writes every change of that
  kind over them; **`--force`** is `--drift=open` and is refused beside any
  other `--drift` (exit `64`).
- **Version mismatch.** When the config's `@effected/schemastore` is not the
  tool's, the command fails with exit `2` naming both versions. Align them
  through the catalog; `--ignore-version-mismatch` runs on with a warning.

Each schema's `drift` rules give an action, `write`, `bump` (refuse and
suggest the next label) or `refuse`, for a contract change and for each kind of
annotation edit (`added`, `changed`, `removed`); the strictest action any part
of a change calls for wins, and `none` / `created` always write. A `bump` on a
schema with no pinned version is a `refuse`.

| `drift` | annotation edit | contract change |
| --- | --- | --- |
| `"open"` | write | write |
| `"semantic"` (the default) | write | bump |
| `"strict"` | bump | bump |
| `{ annotations: { removed: "refuse" } }` | added, changed write; removed refuse | bump |

A `published` key or `drift: "allow"` fails config load (exit `2`): replace
`published: false` with `drift: "open"`, delete `published: true`, and write
`"allow"` as `"open"`. With no `drift`, a contract change to an unversioned or
prerelease schema is refused (exit `1`). Each human line ends `[rules …]`
(the preset's name, or the rules spelled out) unless a flag overrode them, and
a drift line says what the rules call for: `DRIFT contract at 1.2, needs a
version bump → suggest 1.3` or `DRIFT contract, refused by its rules`. Under
each `written`, `would write` and `DRIFT` line the report names up to ten
changed keywords (`removed description (annotation) at
/properties/name/description`), from `DocumentDiff.changes`.

Exit codes: `0` success (including drift a `build` writes under
`onDrift: "warn"`); `1` drift under `error`, a gate failure, a blocked catalog
merge, a stale or orphaned output under `check` (a drifted document under
`onDrift: "warn"` included), or a payload that does not conform; `2` config not found
or failed to load, a version mismatch, or an unreadable payload; `3`
infrastructure failure; `64` usage error. Failures arrive on stderr as the
`@effected/cli-kit` standard report; gate on the exit code.

## `effected package build`

```text
effected package build [--format=human|json] [--no-exe] [--verbose]
```

Builds the package in the current directory from its `package.json` plus an
optional `effected.toml`; a package with neither needs no config. The
`[package.build]` table holds `format`, `declarations` (`"rollup"` or
`"modules"`), `pureCalls`, `externals`, `bundle`, `bundledPackages`,
`dtsExternals`, `bundleNodeModules`, `minify`, `emitDts`, `define`, `plugins`
(module paths exporting a rolldown plugin), `overrides`, `looseFiles`, `copy`, `jsx`,
`manifest.drop`, `meta` and `exe`; `[package.bundle]` shapes the emitted
`bundle.json`. `meta.tsdoc.suppressWarnings` defaults to
`[{ messageId = "ae-forgotten-export", pattern = "_base" }]` and
`meta.optimistic` previews the next versions from pending changesets. Config is
found in two tiers, and within each the first file found is the only one read:
the root tries `<root>/.config/effected.toml`, then `<root>/effected.toml`; the
package tries `<pkg>/.config/effected.toml`, then `<pkg>/effected.toml`, then
`<pkg>/lib/configs/effected.toml`. The package tier then merges over the root
(tables per key; arrays and scalars replace).

Artifacts land in `dist/prod/<group>/{pkg,meta}` with `dist/prod/targets.json`
and `dist/prod/issues.json` beside them; each build also appends to
`.cache/effected/build.jsonl` and `issues.jsonl` at the workspace root. **Read
`issues.json`'s `buildOk` first**: a crashed build can leave every bucket empty.
`--no-exe` skips the single-executable compile, which otherwise runs on any host; `--verbose` measures gzip sizes.

Exit codes: `0` built; `1` the build failed or recorded an error; `2` the config
or a plugin would not load, or the directory is not a package; `3` a file could
not be read or written, or another build of the same package held its lock for
the whole wait; `64` usage error.

Two builds of one package in one tree run one after the other: a build holds
`<root>/.cache/effected/locks/<name>.lock` from before it cleans `dist/prod`
until its journal line is written, and a second one prints who it is waiting
for on stderr and waits up to five minutes. A lock whose process has died is
taken over; delete the file only when no build is running.

## `effected action build`

```text
effected action build [--no-validate] [--no-persist] [--check] [--format=human|json]
```

Bundles a GitHub Action on rolldown from the `[action]` tables of `effected.toml`:
`entries` (`main` `src/main.ts`; `pre`, `post`, `workers` optional), `build`
(`minify` true, `sourceMap` false, `externals`, `ignore`, `importCheck` true),
`validation` (`requireActionYml` true, `maxBundleSize`, `strict`, `allow`) and
`persistLocal` (`enabled` true, `base` `"package"` or `"workspace"`, `path`
`.github/actions/local` under `package` and `.github/actions/<package directory>`
under `workspace`, `dist` true, `actTemplate` true under `package`, false under
`workspace`). Each entry becomes one self-contained ESM file at `dist/<entry>.js`; a
computed `import()` stays native. `ignore` aliases a package to a throwing stub.
Unless `importCheck = false`, each bundle is then imported in an isolated
temporary directory with no `PATH`, which runs an action that has no
`GITHUB_ACTIONS` guard. A worker may be a table of its own,
`[action.entries.workers.<name>]` with `source` and `importCheck`, and
`importCheck = false` there skips that worker alone: the shape for a worker
that exits at import when the environment its action hands it is missing. Each
bundle is then read back, and a raw C0 control byte other than tab, newline and
CR, or a DEL, is the warning `BUNDLE_CONTROL_BYTES`, naming the file, the byte offsets and
the text around them: a NUL makes git treat a committed bundle as binary. Like
the size check it is a warning, fatal only in strict mode (on in CI), and
`--no-validate` skips it. `[action.validation.allow]` maps a warning's code to
a required reason (`BUNDLE_CONTROL_BYTES = "<reason>"`): that warning is still
reported, with the reason as its `allowed`, and does not fail a strict build,
while every other warning does. An error's code or an unknown code there fails
the config. Exit `1` on validation errors, a failed entry or `--check` drift; a missing
`[action]` table, an unloadable config or a refused persist path is `2`; a
usage error (`--check` with `--watch` or `--no-persist`, `--check` with persist
off, `--no-persist` with `dist = false`) is `64`. `--check` stages a build and
compares `action.yml` and `dist/**` byte for byte against the persisted
directory, reports each `changed`, `missing` or `extra` file, and persists
nothing. The staged build lands in the package's `.action-staging`, so `--check`
needs write access to the package.
With `base = "workspace"` and `dist = false` the package keeps no `dist/`: the
bundles stage in `.action-staging`, removed after every build.

## `effected action init`

```text
effected action init [--name=<name>] [--description=<text>] [--local] [--force] [--format=human|json]
```

Scaffolds a new GitHub Action in a directory holding a `package.json`, ready for
`effected action build`: `effected.toml` (`[action.entries] main` and
`[action.persistLocal]` enabled), `action.yml` (`node24`, `runs.main`
`dist/main.js`, branding), `src/main.ts` (the program import and the
`GITHUB_ACTIONS` guard), `src/program.ts`, and a `tsconfig.json` extending
`@effected/plugin/tsconfig/action.json`. `--local` writes `base = "workspace"` and
`dist = false` instead, plus a `.gitignore` (`dist/`, `.action-staging/`) when
the package has none. `--name` and `--description` default to
`package.json`'s `name` (scope dropped) and `description`, and must be one line
without control characters. Every path is inspected before anything is written:
an existing file stops the run with nothing written unless `--force`, and a
symbolic link at any file or directory it writes, or the wrong kind of entry, is
refused even with `--force`, so it never writes outside the directory. It edits
no `package.json`; the report names the packages to add
(`@effected/github-actions`, `effect`, `@effect/platform-node`; devDependencies
`@effected/plugin`, without which the build cannot read the tsconfig, and its
peers `typescript` and `@types/node`) and whether `"type": "module"` is set.
`--format json` prints one `ActionInitResult`. Exit `0` written; `2` no
`package.json`, no usable name or description, an existing file without
`--force`, or a conflict; `3` a write failed after the checks, naming the files
already written.
