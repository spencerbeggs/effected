---
type: Module
title: "@effected/engine"
description: "The effected tool's shared logic, consumed by its CLI and MCP front ends: the identity report both describe themselves with, the ./schema subpath that holds everything effected schema does, from loading a schemastore config to the shipped ajv engines, and the ./build subpath behind effected package build, effected action build and effected action init."
status: draft
x-okfit-kind: package
resource: ../../packages/engine
tags:
  - architecture
  - dx
generated:
  by: "okfit/claude-code"
  at: 2026-12-05T23:09:08Z
x-okfit-integrity:
  generated:
    body: 96a1f764c4cc752d
---

# @effected/engine

`@effected/engine` is where the [effected tool](../decisions/one-tool-beside-the-libraries.md)'s logic lives once, so the [`effected` command](cli.md) and the [`effected-mcp` server](mcp.md) cannot drift. It is an application package, not a library: no library tier applies. It was named `@effected/engine` only after the kit's carrier library moved to [`@effected/kit`](kit.md) ([why](../decisions/carrier-libraries-take-kit-names.md)).

## Surface

- **Root.** `Identity.report({ version, distribution })` returns an `IdentityReport` (`Schema.Class`): `tool` (always `effected`), the front end's `version`, the carrier `distribution` or `null`, and the `effect` version read from the resolved `effect/package.json`. The root never reaches `./schema` or `./build`, so reading identity pulls in no `jiti`, no `ajv` and no build tooling.
- **`./schema`.** The machinery behind [`effected schema build|check|validate`](../interfaces/schema-commands.md) and the `schema_*` MCP tools:
  - `ConfigLoader` finds and evaluates a `schemastore.config.*` through `jiti`, afresh on every call (what it cannot reload is [a limitation](../limitations/mcp-config-reload-cache.md)), with an optional ceiling for discovery.
  - `Runner` is the walk: the frozen-version pre-flight, generation, the drift table, the catalog slice and merged catalog, with every write gated on one `writing` predicate.
  - `SchemaRun` is the shared body of `build` and `check`: it loads the config, runs `VersionCheck`, runs `Runner`, and answers a `RunReport` and a verdict, which a front end maps to an exit code or returns as data. `SchemaValidate` is the same for a payload, and its findings carry the file, line and column of the value they point at.
  - `RunReport`, `SchemaReport`, the catalog reports, `DocumentDiff` and `ValidateReport` are `Schema` classes: the CLI's JSON and the MCP result are encodings of the same classes. `Report` holds only `json`, the `--format=json` document, and `rulesLabel`, a schema's rules as one label; it has no `human`, `markdown` or `warnings`. `StepSummary.append` appends a markdown document it is given to `GITHUB_STEP_SUMMARY`; the engine never calls it, because a read-only MCP call must not write it.
  - `VersionCheck` compares the `@effected/schemastore` version stamped on a config's values with the one the tool was built against ([the check](../decisions/schema-version-mismatch-check.md)).
  - `AjvValidator` and `AjvInstanceValidator` are the one shipped engine for each of the library's two validator contracts ([why they are here](../decisions/schemastore-engine-lives-in-the-cli.md)); they stay exported for a program that drives `SchemaPipeline` itself.
- **`./build`.** The machinery behind [`effected package build` and `effected action build`](../interfaces/build-commands.md) and the `package_build` and `action_build` MCP tools:
  - `BuildRun.run` checks for a `package.json`, finds the workspace root, loads the config and plugins, runs `Bundler.build`, reads `dist/prod/issues.json` back, reads the package's previous sizes from the build journal, appends to the [root journals](../decisions/build-logs-are-journals.md) with this build's sizes, and answers a `BuildRunResult`. A build that crashes or records an error is the verdict `failed` rather than a failure; the error channel holds a run that could not start or record. `BuildRunInput` is `noExe` and an optional `pluginTimings`, which turns on rolldown's plugin-timings check for a profiling session; gzip is measured on every build, so there is no `verbose` input.
  - `BuildProgress` is what `BuildRunDeps.onProgress` is told, live: `Waiting` at most once when another build holds the lock, `Started`, then the bundler's `BundlerProgress` as each event happens (`Planned` once, then one `PassStarted` and one `PassDone` per group and pass), and `Done` last with the issues. A crashed build reports the passes it reached.
  - `BuildRunResult` carries, beside `package`, `verdict`, `issues` and `report`, the optional `wallMs`, `previous` (each target group's size in the package's last successful recorded build) and, in `config`, `formats`, `bundled` and `external` beside `sources`.
  - `ActionRun.run` is the same for a GitHub Action: it fails `NotAnActionError` when there is no `[action]` table, runs `ActionBuilder.build`, and answers an `ActionRunResult`. A build that is not a check appends one `action` line to the build journal with each entry's size; a check appends nothing and reads the journal only when the file exists. A journal that cannot be read or written is dropped with a debug log and never fails the run.
  - `ActionRunProgress` is what `ActionRunDeps.onProgress` is told: the bundler's `ActionProgress` as each event happens, then `Done` with the verdict. `ActionRunResult` carries, beside `verdict` and `result`, the optional `package`, `at`, `wallMs` and `previous` (each entry's size in the last successful recorded action build).
  - **A progress callback cannot end a build.** A failure or a defect in `onProgress` is dropped, in both runs.
  - **The engine renders nothing.** It answers results and progress events as data; the view, the renderers and the levels are [the CLI's](cli.md#the-render-layer), and the MCP server returns the same results untouched. Every field added for the report is optional.
  - `BuildWatch` is the loop behind `--watch` on both build commands; the CLI drives it and keeps the rendering and the exit codes. `run` watches the package directory non-recursively and each top-level directory no exclusion covers recursively, re-armed at startup, on every top-level event and after each batch; and, when the package is not the workspace root, `<root>` and `<root>/.config` filtered to `effected.toml`. It builds once with `Initial` after every watcher is installed, then once per batch that has been quiet for the debounce (100 ms by default), with paths filtered against an `exclude` effect re-read before each batch. An exclusion covers its path, what lies under it, and the directories it lives in. One sequential consumer means changes made during a build become exactly one follow-up. `<root>/.config` is watched while it exists, armed at startup and re-armed whenever `<root>` reports it, one at a time; each such report is a change to `effected.toml`. Any watch stream failing or ending fails `run` with a `PlatformError`, except that a top-level directory's or `<root>/.config`'s watch ending once the directory it armed on is gone (missing, or another inode at the path) is its removal; `build`'s own errors propagate. `target` resolves `{ cwd, root }` and refuses a directory with no `package.json`, an undiscoverable root, or (for an action) a config that loads with no `[action]` table; a config that will not load is not refused. `packageExcludes` is `DEFAULT_EXCLUDES` plus each `[package.build.meta] localPaths` directory inside the package, which every build copies the API model into; `actionExcludes` is `DEFAULT_EXCLUDES` plus an enabled `persistLocal.path` inside the package, unless `persist: false` (`--no-persist`, which writes nothing there). Neither fails. The behaviour the commands promise is in [Watching](../interfaces/build-commands.md#watching).
  - `ActionInit` is the scaffold behind [`effected action init`](../interfaces/build-commands.md#effected-action-init) and `action_init`. `plan` is pure and answers an `ActionScaffold`: the files as data, and the packages their source imports. `write` inspects every target and every parent with `lstat` before writing anything: a symbolic link, the wrong kind of entry, an uninspectable entry or an unwritable file is a `ScaffoldConflictError` that `force` never overrides, and an existing regular file is `ScaffoldExistsError` unless `force`. It then creates the directories, confirms each target resolves inside the directory, and writes each through `AtomicFile` with `links: "replace"`; a failure past the checks is `ScaffoldWriteError`, naming the files already written. `run` reads the name and description it was not given from `package.json` and answers an `ActionInitResult`. It edits no `package.json`.
  - The classes a front end needs are re-exported here, so the CLI keeps no bundler dependency.
- **The error types a run names from a library are re-exported as types**, so a front end annotates what it fails with through the engine alone: `AppendError` (`@effected/jsonl`) from `./build`, and `CanonicalJsonError`, `InstanceValidatorError`, `SchemaConversionError`, `SchemaFileReadError`, `SchemaFileWriteError`, `SchemaValidatorError` and `UndeclaredAnnotationKeyError` (`@effected/schemastore`) from `./schema`.

## Boundaries

- `@effected/kit` is a regular dependency (it supplies `Distribution`); `effect` is a regular dependency, because a tool declares its full stack.
- `@effected/schemastore` and [`@effected/bundler`](bundler.md) are `workspace:*` dependencies, published exact, and `ajv` and `ajv-formats` are exact versions, because each decides what the tool outputs ([the pin chain](../conventions/peer-dependency-discipline.md#cross-effected-dependencies)). `jiti` has a tilde range because the reload behaviour rests on its routing.
- `typescript` and `@types/node` are peers, `typescript` at the literal range [the carrier](plugin.md#boundaries) records, nightlies excluded, because this package depends on [the bundler](bundler.md) directly and is published: installed alone it would otherwise leave the bundler's two required peers unmet ([the rule](../conventions/typescript-stays-in-the-bundler.md)). It imports nothing from either.
- New logic both front ends need goes here, never in a front end. The carrier [plugin](plugin.md) holds nothing but bin shims and one re-export.
- Package-local rules live in the package's `CLAUDE.md`.

## Observability

Spans are `effected.engine.<Module>.<operation>`; `Runner.syncFile` and
`Runner.syncCatalog` are `Debug` detail spans under `Runner.run`. Each
`BuildRun.run` records one `effected.engine.build.duration` observation,
tagged `outcome` (`ok`, `failed` for a failed verdict, a run that could not
finish or a defect, `cancelled` for an interruption), and adds its final
report's issues to `effected.engine.build.issues` by `severity` (`error`,
`warning`, `suppressed`), from `src/internal/metrics.ts`. Action builds are
not counted. The engine is a tool package, so it may log at any level; it
picks no exporter.
