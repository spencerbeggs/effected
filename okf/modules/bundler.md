---
type: Module
title: "@effected/bundler"
description: "The kit's build pipeline as a library: package and GitHub Action builds, API Extractor and the bundle.json schema, SEA executables, the issues.json report and the build journals, returned as typed results that the effected tool's engine wraps for its two front ends."
status: draft
x-okfit-kind: package
resource: ../../packages/bundler
tags:
  - architecture
  - dx
  - release
sources:
  - id: issue-1224
    resource: https://github.com/spencerbeggs/effected/issues/1224
    title: "bundler: create @effected/bundler"
  - id: issue-1225
    resource: https://github.com/spencerbeggs/effected/issues/1225
    title: "bundler: move @tsdoctor/manifest's schema into the kit"
  - id: issue-1227
    resource: https://github.com/spencerbeggs/effected/issues/1227
    title: "plugin: build GitHub Actions through the effected CLI"
  - id: spec
    resource: ../../docs/superpowers/specs/2026-11-06-bundler-research.md
    title: "The bundler research report and the owner's rulings"
  - id: spike
    resource: ../../packages/bundler/__test__/e2e/kit-leaf.e2e.test.ts
    title: "The source-sibling spike, run with EFFECTED_SPIKE=1"
  - id: modules-e2e
    resource: ../../packages/bundler/__test__/e2e/declarations-modules.e2e.test.ts
    title: "Per-module declarations, built and compiled against"
  - id: pure-calls-tests
    resource: ../../packages/bundler/__test__/passes/pure-calls-plugin.test.ts
    title: "Which calls take a mark"
  - id: wildcard-tests
    resource: ../../packages/bundler/__test__/entries/expand-wildcards.test.ts
    title: "What a source wildcard expands to and refuses"
  - id: check-links
    resource: ../../packages/bundler/src/meta/check-links.ts
    title: "The link check"
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T21:38:08Z
x-okfit-integrity:
  generated:
    body: d97628c4c5f3075f
---

# @effected/bundler

## Purpose

`@effected/bundler` builds a package, or a GitHub Action, from its source and its config. It ports `@savvy-web/tsdown-plugins` and the thin orchestration of `@savvy-web/bundler`,[^issue-1224] writes `bundle.json` against the `BundleManifest` schema that came from `@tsdoctor/manifest` and now lives in the pure [`@effected/manifest`](manifest.md), which this package depends on and re-exports from its root,[^issue-1225] and rewrites `@savvy-web/github-action-builder` on rolldown.[^issue-1227]

It exists to end a loop. The kit built with a tool that depended on the kit, so an Effect minor advance had to pass through a kit release, two builder releases and a tsdoctor release before the kit could build on it.[^spec] `@savvy-web/rspress-builder` is not ported, because the [website](website.md) is frozen.

## Dependency posture

It imports tsdown, rolldown, `rolldown-plugin-dts`, `@microsoft/api-extractor` and `@tsdown/exe` at runtime. It stands on kit libraries rather than hand-rolling what they own, among them [`config-file`](config-file.md) and [`toml`](toml.md) for its config and [`jsonl`](jsonl.md) for its journals.

- [`@effected/changesets`](changesets.md) is a `workspace:*` dependency, published exact, and so is this package under [`@effected/engine`](engine.md), per [the pin chain](../conventions/peer-dependency-discipline.md#cross-effected-dependencies).
- `effect` is a peerDependency from `catalog:effected:peers` with a devDependency from `catalog:effected`, like every kit package; the systems bundler's regular-dependency choice is not carried over, because [the one-resolved-effect-copy rule](../conventions/one-resolved-effect-copy.md) needs the consumer's copy.
- `typescript` is a peerDependency at the literal `7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`, nightlies excluded, a range the tool's `engine`, `cli`, `mcp` and `plugin` share ([the rule](../conventions/typescript-stays-in-the-bundler.md)). This is the only package that imports it. API Extractor keeps its own bundled TypeScript 6. The tsconfig presets ship from [the carrier](plugin.md), not from here.

## Module layout

Module-per-concept under `src/` groups, with `Bundler.ts` the orchestrator over them:

| Group | Owns |
| --- | --- |
| `config/`, `config-validation/` | the `EffectedConfig` schema, `effected.toml` discovery and merge, plugin module loading, the fast-fail validator |
| `entries/`, `catalog/` | the package's entry points, `expand-wildcards.ts` (a `./src/*.ts` export pattern into one key per module), `catalog:` and `workspace:` resolution |
| `manifest/` | the emitted `package.json` |
| `targets/` | publish targets and `targets.json` |
| `passes/`, `dts/`, `tsconfig/`, `jsx/` | the JS pass and the declaration pass in [both layouts](#the-two-declaration-layouts), `pure-calls-plugin.ts` ([the marks](#pure-marks-on-the-published-javascript)), and the tsconfigs they run on |
| `meta/` | API Extractor, the API models, `check-links.ts` ([the link check](#links-checked-against-the-finished-model)), composing and emitting `bundle.json` (its schema is [`@effected/manifest`](manifest.md), see [the manifest package](../decisions/manifest-package.md)), the Open Graph image |
| `exe/` | single-executable (SEA) builds |
| `report/` | the issue collector, `issues.json`, and `progress.ts`: `BundlerProgress`, the internal `PassTracker` that emits it, and `PassTracking`, the part of it a `buildTargetGroups` seam is handed |
| `journal/` | the two `.cache/effected/*.jsonl` journals, the `build` and `action` events, and `BuildJournal.previous` |
| `changesets/` | next versions through `@effected/changesets`, for the optimistic API model and [a local build's manifest](../interfaces/build-artifacts.md#the-next-version-in-a-local-manifest) |
| `action/` | GitHub Action builds on rolldown, and `progress.ts`: `ActionProgress`. `ActionManifestPath.ts` resolves the `[action] manifest` key (confined to the workspace root by `@effected/walker`'s `Confine.real`, failing `ManifestPathError`), checks its `runs` paths from its own directory, and writes the persisted copy with those paths rewritten through `@effected/yaml`'s `YamlFormat` ([the manifest](../interfaces/effected-toml.md#the-action-manifest)) |

## Progress and the report's numbers

The bundler tells its caller what is happening and measures what a report shows, and draws none of it.

- **`BundlerBuildOptions.onProgress` receives `BundlerProgress`.** `Planned` comes once, before the first pass, naming the passes each group will run (`js`, `dts`, `loose`, `exe`) and whether the meta pass runs. Each group and pass then gets one `PassStarted` and one `PassDone { group, pass, ms, files, bytes, gzip, ok }`, however many partitions or files the pass ran over: `PassTracker` reports only the first start.
- **A group's `PassDone` events come when the group ends,** not as each pass ends. Partitions interleave `js` and `dts` inside a group, so no pass has an earlier end of its own.
- **The meta pass is one build-level pass.** It runs once for every group, is timed, and reports under the empty group id (`META_GROUP`). Its files are recorded by listing `dist/prod/<group>/meta` after the pass, with bytes and no gzip, and land in `BuildReport.meta`, apart from every target group.
- **Gzip is measured on every build.** The metrics plugin records `gzip` beside `bytes` for each emitted file. `BundlerBuildOptions.pluginTimings`, off when omitted, turns on rolldown's plugin-timings check and nothing else.
- **`PassReport.ok` is written only when `false`.** Absent means the pass finished, so a reader treats absent as ok.
- **`ActionBuilderOptions.onProgress` receives `ActionProgress`.** `Planned` names the steps this run takes, of `validate`, `persist` and `check`: no `validate` with validation off, `check` in place of `persist` under a check, no `persist` when the build is copied nowhere. `StepStarted` and `StepDone { step, ok, detail? }` bracket each, and a `persist` step's `detail` is the directory it copied to. `Entries` names the entries once validation has passed, and each gets `EntryStarted` and `EntryDone { entry, ms, bytes, gzip, ok }`. An entry's `EntryDone` covers its bundle and its load check; the load check is not a step.
- **An action's results carry what its report draws.** `BundleStats.gzip` is each bundle's gzip size, and `ActionBuildResult.persistedTo`, present only when `persisted`, is where the build was copied, relative to the package.
- **A callback cannot end a build.** A failure or a defect in either `onProgress` is dropped.
- **`BuildJournal` records sizes.** `record` takes each target group's `GroupSize` (`{ group, bytes, gzip }`) for the `build` line, `recordAction` appends an `action` line with each entry's, and `previous(package, kind)` answers the sizes of the last successful line of that kind, never failing. `layerAt(root)` creates the journal's directory and file, since an append refuses a missing file. `layerReadAt(root)` opens the journal as it is and creates neither: over it `previous` answers none while the journal is missing, and an append fails `JournalNotFoundError` (#1550). The engine calls all three, and opens a check's journal through `layerReadAt`; [the artifacts contract](../interfaces/build-artifacts.md#the-journals) states the lines.

## Failures and the build span

Manifest resolution runs a config dependency's hook replay, a subprocess, so a
build failure can wrap what a child printed. `BundlerError.message` never
quotes it: the message reads the cause chain only as far as the first failure
`@effected/npm`'s `CatalogResolver.standIn` stands in for (a catalog assembly
or resolution error, a command error, or a wrapper over one), whose own
message names it without the output, and the `failure` stamped in
`issues.json` is that same output-free message. The output stays on `cause`,
and `BundlerError.messageWithOutput()` renders its last 2000 characters after
the message, from the first failure along the chain with its own
`messageWithOutput()`, else from every message along it. The
`effected.bundler.Bundler.build` span is veiled with `SpanVeil.veil` from
[`@effected/telemetry`](telemetry.md): an empty token for the
result and a `BundlerError` rebuilt over `CatalogResolver.standIn` of its
cause, while the caller receives the real ones. A `BuildConfigError`
holds no output and passes as it is. The kit rule is in
[observability standards](../conventions/observability-standards.md#data-safety);
`__test__/Bundler.leak.test.ts` pins it.

## What it does not own

- **Rendering and exit codes.** The bundler returns typed results, reports progress as events and fails with typed errors. Turning them into a report, JSON, an MCP result or a process exit code belongs to [`@effected/engine`](engine.md) and the [`effected` command](cli.md) and [`effected-mcp` server](mcp.md) in front of it, under [the build commands' contract](../interfaces/build-commands.md). The bundler renders no annotations: the command prints them from [its own view](cli.md#the-render-layer).
- **The website.** It writes no docs pages, and it has no `meta.localPaths` copy into `website/lib/models`.
- **Release.** It emits what the release action packs. Publishing stays with the action.

## Load-bearing outputs

Other tools read these, so a change to one moves with its readers. The full contract is [the build artifacts](../interfaces/build-artifacts.md), and what configures them is [`effected.toml`](../interfaces/effected-toml.md):

| Output | Contract |
| --- | --- |
| `dist/prod/<group>/pkg` | the directory the release action packs; `PackedInstall` and the scratchpad's artifact mode read it too, and so does a plain-Node workspace consumer through a source export's `effected-built` condition |
| `dist/prod/<group>/meta` | the API model, `package.json`, `tsconfig.json`, `bundle.json` and `og/` read by tsdoctor, the release action and the construct generator |
| `dist/prod/targets.json` | the publish targets the release action binds to |
| `dist/prod/issues.json` | `buildOk` is the first thing a reader checks, never `errors.length`; the per-package artifact turbo caches |
| `.cache/effected/build.jsonl`, `.cache/effected/issues.jsonl` | the root journals, keyed by package; the build journal's `sizes` are what the next build's size change is read from |
| `process.env.__PACKAGE_VERSION__` | the define that `packages/plugin/src/version.ts` and `packages/cli/src/version.ts` read |

An `exports` target written as the built path, `./dist/foo.js` bare or under `import`/`default`/`types`, is a build source: the entry pass builds it from `./src/foo.ts` and names the output after the export key, so the emitted manifest points it at that file, as for `./src/foo.ts`. A `bin` written that way is rewritten the same way. For an exe build, the entry source in either form (`./src/bin.ts` or `./dist/bin.js`) is left out of the JS pass, and a bare-string export or bin naming it points at the binary. A bare `./src/*.ts` or `./src/*.tsx` under a `*` key is [expanded into one key per module](../interfaces/effected-toml.md#publishing-every-module-with-a-wildcard) before anything reads the exports, and again in `buildEmittedManifest`, which rereads `package.json` from disk.[^wildcard-tests] Any other build source holding a `*` (`./dist/*.js`, or one inside a condition object), and a `*` export key over a literal build source, fail `BuildConfigError` before any pass, since the build emits one entry per key from one literal source and names it after the key; so does a condition object naming the exe source, which only a bare string can point at the binary. A literal `exports` or `bin` target that is not a file in the emitted package warns `exports-pattern-unmatched`, as a pattern matching nothing does; the SEA's path is exempt, since `--no-exe` writes no binary.

The source manifest's `effected-built` condition (`manifest/built-condition.ts`) is checked and stripped before anything reads the exports, because its `./dist/prod/...` target would otherwise read as a build source; it never reaches the emitted manifest. `[package.build.manifest] set` (`manifest/manifest-set.ts`) writes string keys over the emitted manifest, and its `name` becomes the base name of the publish groups and the API model while `issues.json` keeps the source name. Both are specified in [`effected.toml`](../interfaces/effected-toml.md#renaming-the-emitted-package).

The emitted `bundle.json` is a wire format with readers outside this repository, and its fields grow additively.[^spec] Its schema is [`@effected/manifest`](manifest.md). The file was once named `tsdoctor.json`. A build deletes a leftover file of that name from the meta dir and every `localPaths` copy, and never writes one, so a platform-neutral reader never sees a stale identity beside the current one. An authored `tsdoctor.json` at the package or workspace root, at a tier with no `bundle.json`, is never read: the meta pass records a `bundle-manifest-retired-source` warning naming it, so a missed rename is visible in `issues.json`.

## Source-sibling spike

**Verdict, measured 2026-11-06, spike closed: the declaration pass and API Extractor both hold with siblings resolved to source, so the kit builds that way with no `paths` fallback and no `^build` dependency.** The measurements below were taken before the links moved: API Extractor ran under CI's rules for cli-kit and outside them across the kit, and beyond cli-kit `pnpm ci:build` is what exercises CI's rules.[^spike]

`packages/cli-kit` was built in a scratch workspace of its `@effected/*` closure, with no sibling `dist` anywhere. Three alternating runs each, one fresh process per run:

| Siblings resolve to | dts pass | js pass | Whole build | Peak RSS |
| --- | --- | --- | --- | --- |
| source | 462-468 ms | 112-113 ms | 751-757 ms | 294-296 MB |
| `dist/dev` | 453-458 ms | 171-177 ms | 793-801 ms | 298-303 MB |

The dts pass takes 1.03 times as long, against the fallback's limit of 2. Both rows run this bundler, because the old one reports no per-pass time. The old bundler's own prod build emitted the same `index.d.ts` and `package.json` byte for byte.

What the result rests on:

- **cli-kit alone cannot fail this test.** Its public types are explicit, so its declarations stay byte-identical with every sibling link removed. A probe with inferred types crossing a sibling boundary is what discriminates: from source it names `Audience.Audience` of `@effected/env`, and with the links gone the same source emits `any`.
- **A kit-wide sweep agrees.** 48 of the 49 package directories with a `src/` built from source with no `.d.ts` byte difference from the old bundler. `pnpm-plugin-effected` was not compared, since it needs a virtual-module plugin the sweep did not pass. The sweep was a one-off, reading each package's build options from its config of the time by pattern.
- **API Extractor's output does not move, within what the sweep measured.** A second sweep with the meta pass on built the same 48 packages, and every `.api.json`, meta `package.json`, `tsconfig.json` and `tsdoctor.json` matched the old bundler byte for byte, with no errors. That sweep ran with `ci: false` and no suppressions, so `ae-forgotten-export` could not be fatal in it. Only cli-kit is proven under `ci: true`, with its own suppressions. `kit` and `mcp-kit` also list a stale `engine.api.json` and `mcp.api.json` in the old dist, which neither bundler wrote.
- **A symlinked `src/` would have answered the wrong question.** tsgo and rolldown realpath it, and its siblings then resolve through the main checkout's links.

**A sibling's source is accounted as suppressed.** 23 of the 48 packages reported `ae-wrong-input-file-type` once, naming a file in a sibling's `src/`, because API Extractor's diagnostics run follows a sibling import to its `.ts` source. It does not reach the model. The handler classifies that message as suppressed when the file's realpath lies outside the package's own, so `issues.json` stays clean; the same message about a file inside the package stays a warning, since that means its own declarations reached its source. The suppression also hides a file reached through a tsconfig `paths` alias that resolves outside the package.

**An own-source leak is judged from the program's file list, not from that one message.** API Extractor reports `ae-wrong-input-file-type` for only the first non-declaration file of its program, so a sibling's file sorting first would hide an own `.ts` behind it. After each run the handler reads the program's source files and reports, as a warning with the same code and in the program's own path form, every non-declaration `.ts`, `.tsx`, `.mts` or `.cts` whose realpath lies inside the package and outside its `node_modules`, skipping a file API Extractor's own message already named. One rule decides own versus foreign for both: a file under the package's `node_modules`, linked or real, is foreign, so its message is suppressed too. `suppressWarnings` applies to the scanned file as to the message. An own `.js` reached under `allowJs` is not scanned.

Inlining is the other edge: **tsgo declares only the package's own project, so `bundledPackages` naming a sibling inlines the sibling's built declarations rather than its source.** The partition's dts-emit tsconfig maps that sibling, and only that sibling, to `dist/prod/<canonical group>/pkg`, the one case that writes `paths`, and a sibling with no build fails `BuildConfigError` before any pass. A package inlining a sibling therefore needs `dependsOn: ["^build"]`, the single exception to the no-`^build` verdict. The spike pins both halves. In the kit only [`@effected/plugin`](plugin.md) sets `bundledPackages`; [vitest-agent](../consumers/vitest-agent.md) does too, for its reporter and UI API docs.

The edge this leaves: **a sibling's public function whose return type its entry point does not export gives a consumer's inferred declaration an `any` from source**, which tsgo writes without a diagnostic. From a sibling that exports `"./*"` tsgo names the type by the file that holds it instead, `import("@effected/env/internal/…")` included, though the published manifest's `"./internal/*": null` refuses that path. The spike pins both. The rolled-up `dist` gave a different wrong answer for the same site, a dangling name or a copied structure. For every sibling, its own API Extractor gate makes a public function returning an unexported type fatal in CI (`ae-forgotten-export`). For a sibling with a flat index there is a second guard, because the meta pass reports the consumer's `any` as [an inferred-any export](#exports-the-declaration-pass-typed-any). For a sibling that exports `"./*"` no `any` is written, so that check does not see it and the sibling's own gate is the only one.

## The two declaration layouts

[`[package.build] declarations`](../interfaces/effected-toml.md#declarations-one-file-per-entry-or-per-module) chooses how the published `.d.ts` files are laid out. The bundler's default is `"rollup"`; the kit's root config sets `"modules"`, for the reasons in [the Decision](../decisions/per-module-declarations-are-the-kit-default.md). What differs inside a build:[^modules-e2e]

| | `"rollup"` | `"modules"` |
| --- | --- | --- |
| Declaration pass | one build per entry, bundling | one unbundled build over every partition's entries, plus one per `outSubdir` partition |
| `.d.ts` in `pkg/` | one per entry | one per source module, which entries import |
| `dist/prod/<group>/declarations` | a second, per-module tree for API Extractor's diagnostics | not written |
| The published `.cjs` of a dual package | the declaration pass's, one bundled file per entry | the JS pass's, one per module |
| `overrides` partitions | each builds on its own | those with one `platform` and `css` and no `outSubdir` share a JS pass per format |
| API Extractor | a model run over each rolled-up entry and a diagnostics run over the per-module tree | one run per surface, over `pkg/` |
| `{@link}` targets | checked by API Extractor | [checked by the build](#links-checked-against-the-finished-model) |

- **`"modules"` cannot inline another package.** `Bundler.build` refuses a non-empty `bundle` or `bundledPackages` and `bundleNodeModules = true`, in the base or in any override, before any pass. A type that the declarations reach in a package the manifest does not declare as a runtime dependency is found only when the pass runs, and fails then. Both are `BuildConfigError`.
- **One source file publishes one declaration file,** so two export keys over one source are refused, naming both keys. A module of its own that re-exports the other answers it.
- **Partitions that cannot share a pass must not trim a module they share.** Each build keeps only the exports its own entries use, so the later one would replace the earlier one's copy with less in it. The build compares them and fails `BuildConfigError` at `overrides`, naming the module and what it lacks.
- **An entry's module that the index re-exports as a namespace gets no model run of its own.** The index's run holds it. Every other entry gets one, and all are merged into one model.
- **API Extractor reads this layout as if it were a fault.** It calls a type forgotten when one entry names it and another exports it, and asks for a release tag on a constant such as `X_base` that no entry exports. Those messages go to the `suppressed` bucket (`isRestatedMessage`). A type that no entry exports is reported as before, once however many entries reach it, and fails under CI.

## Links checked against the finished model

**With `declarations = "modules"` the build checks every `{@link}` itself, over the package's one finished model.** API Extractor cannot follow a link through a module exported as a namespace (`{@link AtomicFile.write}`) and calls it unresolved, so its own `ae-unresolved-link` messages are dropped and `meta/check-links.ts` answers instead.[^check-links] A rollup build keeps API Extractor's.

- **A dead link is an `ae-unresolved-link` warning, source `api-extractor`, with the build's own text:** `The @link reference could not be resolved: "Vault.missing", in the comment of "linked"`. A `suppressWarnings` rule reaches it, but a `pattern` written for API Extractor's wording does not match it. It is never fatal, and it carries a line only for a comment written inside a type.
- **A name is looked up in the root's exports, in its own entry's, and in the module it is written in** when that module is exported as a namespace. A link by path, `pkg/sub#X`, is looked up in that entry, or in the namespace that holds it. A link into another package is not checked.
- **Any declaration of an overloaded or merged name answers a bare link.** API Extractor calls that link ambiguous. A link with a selector must match it.
- **Inherited members resolve** through the bases the model holds, an unexported `X_base` included. Where a base lies in another package the members cannot be known, so nothing is reported and a misspelling passes.
- **A link to an item the model leaves out is dead:** a private or `@internal` item, or one no entry exports. A static that `Schema.Class` or another Effect factory gives a class is one the model does not hold.
- **An item API Extractor renamed is found by its own name.** It writes an entity named like a global, such as `File`, as `File_2` in the model, in both layouts. The check reads `{@link File}` as `File_2` only when the entry exports `File` and not `File_2`, and then `{@link File_2}` is dead.
- **A link answers to the names an entry exports, and to no other,** as in a rollup build. With `export { impl as one, impl as two }`, `{@link one}` and `{@link two}` are live and `{@link impl}` is dead, and `{@link default}` is live when the entry has a default export. The export graph gives the check each exported name with the one it is declared under (`EntryExports.locals`), because the model holds an item exported under several names, or as the default, once, by its declared name. A docs site built from the model therefore lands on that name.
- **A check that cannot read the model fails the build.** When the build has already failed it is a warning instead, `link-check-failed` (source `meta`), so it cannot hide the first failure. Links go unchecked when API Extractor stopped before it wrote every entry's model.

## Pure marks on the published JavaScript

[`[package.build] pureCalls`](../interfaces/effected-toml.md#pure-marks-on-top-level-calls) puts `/* @__PURE__ */` on the calls a published module makes while it loads and binds to something: a variable's initializer, a default export, a class's `extends` and a static field. A consumer's bundler can then drop the ones whose binding it never uses. `passes/pure-calls-plugin.ts` works on each finished chunk.[^pure-calls-tests]

- **A call is marked only where dropping it loses nothing but its value.** A bare statement, a call inside a function, an awaited call, `require`, the right side of an assignment and a static block's calls are left alone, and so is a call whose callee holds an `await`, an `import()`, a `require`, an assignment, an update, a `delete`, a static block or a discarded call.
- **A chunk is marked whole or not at all.** One that holds an excluded module or another package's, or that has a source map, keeps every byte, and so does one the parser refuses. Loose files are never marked. So in a dual rollup build, whose `.cjs` is one file per entry, one excluded module leaves the whole `.cjs` unmarked.
- **The hazard is a call that binds a value and also changes something else,** such as `const registry = Object.assign(shared, { x })`. The mark says dropping it is safe. Such a module belongs in `exclude`.
- **An `exclude` that names no module the build wrote warns `pure-calls-exclude-unmatched`,** once per build.
- **The marks have limits.** esbuild keeps an unused class that has a computed member key such as `[Equal.symbol]`, and all that the class uses, whatever marks the pass writes; [the measurement](../measurements/esbuild-keeps-unused-schema-classes.md) has the forms tried. It also keeps a `Schema.Class` whose fields read `Schema.X` when `Schema` comes from the `effect` root, because a property read may run code. rolldown with `minify` off keeps one when Effect is external, however `Schema` is imported. An esbuild consumer gains from a subpath import and not from a root index of `export * as X`. Minified rolldown output keeps the comments of what it retains; [the build measurement](../measurements/per-module-declarations-build-time.md) has the sizes.

## Exports the declaration pass typed any

**When tsgo cannot name an export's inferred type, it declares the export `any` and reports nothing to the build** (TS2883 appears only in a typecheck with `declaration` on). `@effected/cli` once published `export declare const makeRootCommand: any;` from a clean build this way. Issue 1593 added the check, `meta/inferred-any.ts`, which the meta pass runs once per group after its API Extractor runs:

- **In a rollup build each `overrides` partition has its own per-module declarations.** The base writes `dist/prod/<group>/declarations`, the partition at position N writes `.partition-N` inside it, and an `outSubdir` partition writes its subdirectory. The pass trims a module to what its own entries use, so in one shared directory the later of two partitions that reach the same module, their own or an inlined one, replaced the earlier one's copy, and API Extractor then failed with `diagnostics-harvest-failed`.
- **It reads the per-module declarations, never a rolled-up entry.** They are under `dist/prod/<group>/declarations` in a rollup build and are `pkg/` itself with `declarations = "modules"`, where a `.d.ts` with no map is a hand-written one and is skipped. Each file is parsed for a top-level export typed exactly `any`: an exported `const`, `let` or `var` declared `: any`, an exported function returning `any`, or a local declared that way that an `export { … }` clause or `export default` names. API Extractor sees only a well-formed `any`, which is why the check is not an API Extractor message.
- **The source decides.** The `.d.ts.map` beside the file leads to the source file and line. An export the source annotates `: any`, initializes with an `as any` or `<any>` assertion, or (for a function) annotates as returning `any` is skipped. An export with no map back to a source is reported at its declaration.
- **Code `inferred-any-export`, source `meta`, naming the export and its source file and line.** Locally it is a warning tagged `ciFatal`. Under `ci: true` it is an error and the build fails with `MetaGenerationError` once every entry has recorded its diagnostics, the same shape as `ae-forgotten-export`. A `suppressWarnings` rule with `messageId = "inferred-any-export"` suppresses it into the `suppressed` bucket. A scan that cannot read the declarations warns `inferred-any-check-failed` and fails nothing.
- **It runs only with the meta pass.** A build with no meta pass, or `emitDts = false`, gets no such report.

The kit's own gate also catches this class: each package builds after `types:check:src`, a typecheck without `__test__` with `declaration` on, which reports TS2883. A typecheck that includes tests can hide it, because a test importing the package the inferred type names makes the name reachable. The bundler check covers a consumer with no such gate. The full kit built with no `inferred-any-export` on 2026-12-06, and no per-module declaration in it is typed `any`.[^inferred-any-e2e]

## The `.cjs` of a dual package

**With `format = ["esm", "cjs"]` and rolled-up declarations, the declaration pass writes the published `.cjs`, over the JS pass's.** With `declarations = "modules"` that pass writes no JavaScript, so the JS pass's `.cjs` ships, one file per module, already minified, stamped, marked and escaped. The rest of this section is about the rollup. tsdown's `dtsOnly` drops only the ES module chunks. The two files differ: the JS pass emits one file per module, the declaration pass one bundled file per entry. So the pass is given what decides that file's bytes in the JS pass: `minify`, the version stamp that keeps an inlined package's own version, the interop plugins and the control-byte escape. It also gets [the pure marks](#pure-marks-on-the-published-javascript). Without the first two, a minified package shipped an unminified `index.cjs`, and a package inlined by `bundle` reported the bundling package's version there while `index.js` reported its own.

- **Dropping the re-emitted `.cjs` was rejected:** the per-module file would take its place, changing what every dual package with rolled-up declarations publishes.
- `minify` is passed only when it is on. An explicit `false` replaces tsdown's `dce-only` default and rewrites unminified output.
- Declarations are byte-identical with it on and off, since tsdown minifies none.

## Control bytes in a package

**A package build escapes raw control bytes in every JS and declaration file it writes, minified or not** (#1820). Rolldown prints some controls raw in any mode: `"\x01"` and `"\x7f"` came out as bytes in `index.js`, `index.cjs` and a loose file with `minify` off and on, and the declaration pass printed `"\x1b["` raw in a literal type. `passes/escape-controls-plugin.ts`, the plugin [the action bundle](#action-bundle-spike) uses, therefore runs in the JS, declaration and loose-file passes, after the configured plugins.

- **The declaration pass needs it for more than declarations.** Under a dual format with rolled-up declarations it writes the `.cjs` again over the JS pass's. tsdown emits the `.d.cts` from a separate build that takes no `plugins`, so the pass adds the plugin there through `inputOptions`.
- **What has no escape is a warning, `bundle-control-bytes`.** A comment and a tagged template's text keep their bytes. Each group reports one warning per file, from the last pass that wrote it, so the offsets are the published file's. A chunk rolldown's parser refuses keeps its bytes and is reported the same way.
- **It is never fatal, under `ci: true` either.** The two `ciFatal` codes mean the published types are wrong. Here the package works, the byte may sit in a dependency's licence comment, and a package build has no allow list for it, so a fatal finding could leave an author no way to release. It follows `exports-pattern-unmatched`.
- The SEA binary and files copied from `public/` or by `copy` are not read.

## Action bundle spike

**Verdict, measured 2026-11-06, spike closed: rolldown bundles silk-release-action's five entries, one self-contained ESM file each, smaller than rspack and with the same runtime behaviour as far as a run can get. It takes one setting that its default gets wrong silently: `resolve.mainFields` must lead with `module`.** The spike is `packages/bundler/__test__/e2e/action-spike.e2e.test.ts`, opt-in through `EFFECTED_ACTION_SPIKE`.

It ran silk-release-action 5.10.6 on rolldown 1.2.16 and Node 26.13.0, with `platform: "node"`, `format: "esm"`, treeshake and minify on, `codeSplitting: false`, `node:` builtins external, and `supports-color` and `kerberos` aliased to a virtual throwing stub. The rspack column is that repository's committed `dist/`:

| Entry | rolldown | rspack | Build |
| --- | --- | --- | --- |
| `pre` | 348,634 B | 406,590 B | 161-174 ms |
| `main` | 2,368,768 B | 2,452,915 B | 324-352 ms |
| `post` | 348,553 B | 406,398 B | 115-152 ms |
| `changelog-silk` | 1,072,406 B | 1,095,259 B | 149-155 ms |
| `changelog-default` | 1,072,413 B | 1,095,266 B | 144-149 ms |

Every bundle imports from a directory outside the checkout with no `GITHUB_*` variable set, carries no build-machine path, and is byte-identical from a second build. With `GITHUB_ACTIONS` set, `pre`, `main` and `post` exit as the rspack bundles do and report the same `::error::` lines. `main` stops at the missing `INPUT_APP-CLIENT-ID`, so nothing past the input read has run in either bundle.

**Warnings.** With rolldown's default checks a build logs nothing: not for `import.meta`, not for a `require` of a builtin, not for the computed `import()` in `@changesets/apply-release-plan`, and not for the broken UMD bundle below. With `checks.circularDependency` on it logs only `CIRCULAR_DEPENDENCY`: 17 for `pre`, 18 for `main`, 17 for `post` and 2 for each worker, all in third-party packages (apache-arrow, `@redis/client`, semver, jju).

`ActionBundle` carries all of this, and each setting has a test that fails without it. What the action builder carries:

- **Module-first resolution, a requirement of the action bundler.** Rolldown's node default is `["main", "module"]`, which takes jsonc-parser's UMD build. Its factory receives `require` as a value, so its relative requires stay runtime calls: `Cannot find module './impl/format'` at import, in `main` and both workers, and a clean build. Set `resolve.mainFields` to `["module", "main"]`.
- **An import check.** That break shows up only when the bundle loads, so a clean rolldown run does not show a bundle works. It runs in a temporary directory with a scrubbed environment and a hard bound, and `build.importCheck = false` turns it off for an action with no `GITHUB_ACTIONS` guard. A worker's own table can set `importCheck = false` to exempt that bundle alone, for a worker that exits at import when the environment its action gives it is missing.
- **`__dirname` and `__filename`.** Rolldown leaves them bare, and they die with a `ReferenceError` when called, not at import, so an import check misses them. No bundle here references either. A fixture shows `transform.define` to `import.meta.dirname` and `import.meta.filename` works.
- **`process.env.NODE_ENV` defined as `"production"`.** Rspack's production mode did this, and rolldown does not.
- **A real path for the cwd.** In unminified output rolldown names each module relative to its cwd, so a cwd reached through a symlink writes the machine's layout into the bundle and breaks byte-identical builds.
- **One build per entry**, with `codeSplitting: false`, plus `dist/package.json` holding `{ "type": "module" }`.
- **`ignore` as a `resolveId` and `load` plugin.** A virtual module needs no stub file on disk. Both stubs reached `main` and neither loaded at import. A package imported statically rather than through a guarded `require` or `import()` would throw at load.
- **`comments: { legal: true, annotation: false, jsdoc: false }`.** It keeps license banners inline, 4 `/*!` blocks in `main` against rspack's 3, with no sidecar file to fold back. `legalComments` is deprecated in favor of it. Comments marked `@preserve`, such as `v8 ignore` ones, stay too, as they do under rspack.
- **Raw control bytes escaped after minification.** Rolldown's printer and minifier write control characters raw, however the source builds them. `passes/escape-controls-plugin.ts` rewrites those in literals to `\xNN` in `generateBundle`, which sees each chunk as minified and its map as the asset to be written, so no `renderChunk` hook would do: that one runs before the minifier. It finds the literals with rolldown's own parser, only when the chunk holds such a byte, and shifts the map's columns, counting lines by every ECMAScript line terminator as rolldown does. The package passes run it too ([control bytes in a package](#control-bytes-in-a-package)).
- **Circular-dependency checks off, or filtered to first-party modules.** Turned on, they report only third-party cycles here.

Three rspack workarounds have no counterpart. A CJS `require` of a builtin goes through `createRequire(import.meta.url)` and has real CommonJS semantics, `import.meta.url` stays a runtime expression, and a computed `import()` stays native, which is why `[action.build]` has no `nativeDynamicImports`. The fixture runs all three.

Not measured in the spike: `build.externals`, `build.sourceMap`, Windows, and any path through `main` past its inputs.

## IO through `R`

Issue 1254 is closed: every read and write the bundler makes itself goes through core `FileSystem` and `Path` in `R`, under [requiring core in `R`](../conventions/require-in-r-default.md). That covers the orchestrator, the action builder, the tsdown passes (`passes/build-target-groups.ts`, `passes/sync-public.ts`, the temporary tsconfigs in `dts/resolved-tsconfig.ts`, the sibling lookup in `dts/bundled-siblings.ts`), the meta pass (`meta/run-pass.ts`, `generate.ts`, `api-extractor.ts`'s derived tsconfig, `scrub-declaration-maps.ts`, `tsdoc-config.ts`, `tsconfig-resolver.ts`, `bundle-source.ts`, `og-image.ts`), catalog resolution and the optimistic next-version read. No module builds its own Node platform layer any more, and `tsconfig/sync-options.ts`, the `node:fs` backing of `TsconfigLoaderSync`, is gone: the passes resolve tsconfigs with the effectful `TsconfigLoader`. `Bundler.build` and `ActionBundle.build` still require exactly `FileSystem | Path`, so the engine's provision did not change. tsdown, rolldown, API Extractor and the SEA compiler read and write the host disk, so a real build needs the host's layers (`NodeServices.layer`), and a memory filesystem suits only a build whose passes are all seams.

Two boundaries are crossed rather than converted:

- **A rolldown hook is a plain async callback.** `emitManifest` returns `Effect<Plugin, never, FileSystem | Path>`: it captures its services with `Effect.context` and runs the `generateBundle` reads through `Effect.runPromiseWith`.
- **`BundlerSeams` keeps its promise and sync member types**, and so do the injectables on `RunMetaPassOptions`. The real defaults are effects, so the orchestrator runs a default with `yield*` and a supplied seam through `Effect.promise`; a test cannot pass the real function as a seam. A rejected seam promise is a defect, as before. A failing real pass now fails with its typed error, usually a `PlatformError`, which `Bundler.build` folds into `BundlerError` as before, but with the `PlatformError`'s text where a Node errno message used to be.

What still imports `node:fs` or `node:path`, each with a comment at the import:

- `meta/api-extractor.ts`: `canonicalPath` (`realpathSync.native`) runs inside API Extractor's synchronous `messageCallback`, which has to decide a message's suppression before it returns, and core `FileSystem` has no synchronous `realPath`.
- `passes/target-groups.ts`: the installed `rolldown-plugin-dts` version, read from the bundler's own toolchain through `import.meta.resolve`, and pure `join`s in its synchronous, exported derivers.
- `meta/og-satori.ts`: the bundled font and the renderer peers' versions, both read from the bundler's own install through module-relative paths.
- `meta/check-links.ts`: `node:fs` only, because API Extractor's model reader is synchronous and reads the host disk, and the link check runs beside it.
- `internal/native-realpath.ts`: `realpathSync.native` again, for the canonical path tsgo looks a project up by.
- `passes/pure-calls-plugin.ts`: pure string operations from `node:path` in a synchronous plugin factory.
- `passes/loose-files.ts`: `basename` and `extname`, pure string operations in a synchronous, exported normalizer.
- `exe/build.ts`: the scratch directory is the SEA compiler's own working tree.
- `action/import-check.ts`: the scratch directory is the HOME, TMPDIR and cwd of the child Node.
- `config/plugins.ts`: `node:path` only, because the resolved module goes straight to jiti.

`meta/og-image.ts` still provides `NodeCrypto.layerDigest` itself: the cache key needs `Digest`, and requiring it in `R` would widen `Bundler.build`'s requirements past `FileSystem | Path`.

Live-view e2e coverage on a real pty is also a follow-up, because a captured run cannot see the [JSX-under-tsx class of failure](../decisions/bundler-bootstraps-from-source.md).

## Decisions

- [One build target from source links](../decisions/one-build-target-from-source-links.md)
- [Per-module declarations are the kit default](../decisions/per-module-declarations-are-the-kit-default.md)
- [The bundler bootstraps from source](../decisions/bundler-bootstraps-from-source.md)
- [`effected.toml` is the build config](../decisions/effected-toml-is-the-build-config.md)
- [Build logs are journals](../decisions/build-logs-are-journals.md)

[^issue-1224]: Issue 1224, `bundler: create @effected/bundler`.
[^issue-1225]: Issue 1225, `bundler: move @tsdoctor/manifest's schema into the kit`.
[^issue-1227]: Issue 1227, `plugin: build GitHub Actions through the effected CLI`.
[^spec]: `docs/superpowers/specs/2026-11-06-bundler-research.md`, sections 1, 2, 5 and 12.
[^spike]: `packages/bundler/__test__/e2e/kit-leaf.e2e.test.ts`.
[^modules-e2e]: `packages/bundler/__test__/e2e/declarations-modules.e2e.test.ts`; the refusals before any pass are pinned in `__test__/config/BuildConfig.test.ts` and `__test__/Bundler.test.ts`.
[^pure-calls-tests]: `packages/bundler/__test__/passes/pure-calls-plugin.test.ts`, and the built package in `__test__/e2e/pure-calls.e2e.test.ts`.
[^wildcard-tests]: `packages/bundler/__test__/entries/expand-wildcards.test.ts`, and the built package in `__test__/e2e/wildcard-exports.e2e.test.ts`.
[^check-links]: `packages/bundler/src/meta/check-links.ts` and `generate.ts`; the cases are in `__test__/meta/check-links.test.ts`.
[^inferred-any-e2e]: `packages/bundler/__test__/e2e/inferred-any.e2e.test.ts` and its fixture `__test__/fixtures/inferred-any`.
