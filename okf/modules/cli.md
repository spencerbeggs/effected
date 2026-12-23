---
type: Module
title: "@effected/cli"
description: "The effected command: effected package build, effected action build, effected action init and effected schema build, check and validate over effect/cli and @effected/cli-kit, every one printed through one run view and its renderers, with --version and --help, run by a bin that a carrier shim can wrap with its own distribution identity."
status: draft
x-okfit-kind: package
resource: ../../packages/cli
tags:
  - architecture
  - dx
generated:
  by: "okfit/claude-code"
  at: 2026-12-23T04:58:41Z
x-okfit-integrity:
  generated:
    body: bf0cd087910c2f85
---

# @effected/cli

`@effected/cli` is the `effected` command, a front end of the [effected tool](../decisions/one-tool-beside-the-libraries.md). It is an application package with no library tier. A consumer installs [`@effected/plugin`](plugin.md), not this package; the CLI presentation library is [`@effected/cli-kit`](cli-kit.md) ([the rename](../decisions/carrier-libraries-take-kit-names.md)).

## Surface

- `makeRootCommand(deps)`: the command tree, closed over the process boundary it runs against. It answers `--version`, `--help`, the shared audience flags (`--human`, `--agent`, `--ci`) and three subcommands, `package`, `action` and `schema`.
- `effected schema build|check|validate`: the schemastore commands. Their flags, drift policy, exit codes, catalog and reports are [the schema commands' contract](../interfaces/schema-commands.md), carried over from the companion package they replaced with `--ignore-version-mismatch` and a line diff added ([why they are here](../decisions/schema-commands-live-in-the-tool.md)). This package owns what a front end owns: the flags, every exit code (the engine answers verdicts as data), the `--force` and version-mismatch warnings, the step-summary append, and the report.
- `effected package build`, `effected action build` and `effected action init`: [the build commands' contract](../interfaces/build-commands.md). As with `schema`, this package owns the flags, every exit code, the annotations, the step-summary append and the report. The engine's build entry is imported only when the command runs, so `--version` and `schema` never load the bundler's toolchain.
- `--quiet` and `--verbose` on every command, and one report for all of them: [what a run prints](../interfaces/build-commands.md#what-a-run-prints).
- `main(options?)`: runs the program on the Node services under `CliRuntime.main`; `options.distribution` is the carrier the bin was installed through, which appends `via <name> <version>` to `--version`.
- `run`: the same program over a supplied platform layer, so tests drive it in-process over `@effected/memfs`.
- `CLI_VERSION`: the package's own version, replaced at build. The typed errors a run ends with (`DriftError`, `GateError`, `StaleError`, `CatalogMergeError`, `ValidationFailedError`, `NoConfigError`, `SchemaConfigError`, `SchemaRunError`, `BuildFailedError`, `PackageConfigError`, `PackageRunError`, `ActionBuildFailedError`, `ActionConfigError`, `ActionInitError`, `ActionRunError`, and the two usage refusals `ConflictingLevelError` and `WatchUnderCiError`) are exported.
- `CommandError` and `CommandServices`: what `makeRootCommand`'s tree fails with and requires. `CommandError` is the union of `SchemaCommandError` (`SchemaExecuteError` for `build` and `check`, `SchemaValidateError` for `validate`), `PackageCommandError` and `ActionCommandError`. The root, each group, and the `schema` and `package` commands with their `execute` bodies are annotated with these, never inferred: the source typecheck cannot name an inferred `@effected/jsonl` or `@effected/schemastore` error (TS2883), and the build's declaration pass emits `any` for it without a diagnostic. Every library failure is mapped to one of this package's own errors, so none of these unions names `@effected/jsonl` or `@effected/schemastore`, and this package depends on neither at run time.

## The render layer

Every command prints through one view model and one set of renderers, so the commands read as one tool and a settled live frame cannot disagree with the report below it.

- **`render/RunView.ts` is the view model, and it is data.** A `RunView` is the command and its subject, notices, groups of rows (each row a state, a name, a time and cells), verbose blocks, issues, suppressed diagnostics, diffs, a check's drift, hints, a failure and the verdict. It also holds `Setting` (`terminal`, `plain`, `ci`, `agent`) and `Level` (`quiet`, `default`, `verbose`), so `render/` never imports `commands/`.
- **`render/from/` has one mapper per command,** and nothing else in the package knows an engine type: `package.ts`, `action.ts`, `init.ts`, `schema.ts` and `validate.ts`. Each exports a `from*` that builds the finished view from the engine's answer (`fromPackage`, `fromAction`, `fromInit`, `fromSchemaRun`, `fromValidate`). The three commands that draw live also export `initial*`, the view before any progress, and `reduce*`, the view after one progress event (`reducePackage`, `reduceAction`, `reduceSchema`).
- **Three renderers draw a view.** `Lines.ts` (`renderLines`) is plain lines for a pipe, an agent and a CI log, where it adds `::group::` blocks and prints each diagnostic as a workflow annotation. `ViewDoc.ts` (`renderDoc`) is a `Doc` for a terminal, with colour, status marks and links, and its `renderRows` is the header and the rows alone. `Summary.ts` (`renderSummary`) is step-summary markdown. `ViewDoc` draws the columns `Lines` lays out (`layoutGroup`), and both take which issues to print in full, roll up or count from `issues.ts`. `format.ts` spells sizes and times, `paths.ts` shows a path relative to the working directory, and `DiffDoc.ts` draws a document's diff.
- **`commands/output.ts` decides and prints.** `resolveOutput` turns the audience, `CliInteractive`, `--format`, `--quiet` and `--verbose` into an `Output` (`setting`, `level`, `format`, `live`) once per run, and fails `ConflictingLevelError` at exit 64 when both level flags are given. `emit` prints a finished view for that output: the JSON document on stdout with the lines on stderr under `--format=json`, the `Doc` on a terminal, the lines otherwise. It then appends the step summary, unless the command says not to.
- **`commands/live.ts` is the one door to the live frame.** `runLive(live, { initial, reduce, walk, settle })` runs a command's walk. When `live` is false it loads nothing. When it is true it imports `render/LiveView.ts` dynamically and runs the walk under `withLiveView`, which folds each progress event with the command's `reduce*` and settles the frame to `settle`'s finished view; the command then calls `emit` with `rows: false`, so the frame is the top of the report.
- **`render/LiveView.ts` is the only module that imports React or `@effected/cli-kit/ui`, and so Ink.** It draws the kit's `DocView` over `renderRows`, so the settled frame is the report's rows by construction. An agent, CI or piped run never loads it, which a built-bin test pins with a recorder of every resolved module, and the package and action build e2e tests assert the same on their own builds. A watch's rebuild, `schema validate` and `action init` draw no frame.
- **Marks, colour and links come from the kit.** Status marks are `Status.core`'s, in its ASCII spelling for an agent; colour is `CliTheme` tokens through `Doc`; links go through `Doc.link`. No renderer writes a glyph or an escape code of its own, and every string from a diagnostic, a path or a config goes in as data.

There is no per-command renderer: a command that needs something new in its output adds it to the view or its mapper.

## Boundaries

- The `effected` bin is declared here and again by the carrier, a [supported shared-bin choice](../decisions/carrier-only-declares-bins.md): the agent plugin's one-off fallback runs a front end, and a one-off runner cannot choose between two bins of one package.
- Shared logic belongs in [engine](engine.md): this package holds `@effected/engine` as a `workspace:*` dependency, published exact ([the pin chain](../conventions/peer-dependency-discipline.md#cross-effected-dependencies)). It reaches [the bundler](bundler.md) only through the engine.
- `typescript` is a peer at the literal range [the carrier](plugin.md#boundaries) records, nightlies excluded, and the tsconfig presets ship from the carrier rather than here.
