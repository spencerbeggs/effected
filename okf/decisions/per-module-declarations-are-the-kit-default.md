---
type: Decision
title: Per-module declarations are the kit default
description: 'The root effected.toml sets declarations = "modules", so a kit package publishes one .d.ts per source module and its entries share them, while the bundler''s own default stays "rollup" and the two packages that inline other packages set "rollup" themselves.'
status: stable
tags: [architecture, bundle, dx]
sources:
  - id: root-config
    resource: ../../effected.toml
    title: The kit's build defaults
  - id: plugin-config
    resource: ../../packages/plugin/effected.toml
    title: The carrier, which inlines the tool
  - id: pnpm-plugin-config
    resource: ../../packages/pnpm-plugin-effected/effected.toml
    title: The config dependency, which inlines what it imports
  - id: issue-1780
    resource: https://github.com/effected-dev/effected/issues/1780
    title: "bundler: entries of one package do not share declarations"
  - id: declaration-pass
    resource: ../../packages/bundler/src/passes/build-target-groups.ts
    title: Both layouts, and why a rollup is one build per entry
  - id: build-config
    resource: ../../packages/bundler/src/config/BuildConfig.ts
    title: The declarations key and its default
  - id: bundler
    resource: ../../packages/bundler/src/Bundler.ts
    title: What modules refuses before any pass
  - id: modules-e2e
    resource: ../../packages/bundler/__test__/e2e/declarations-modules.e2e.test.ts
    title: The layout, compiled against by a consumer
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T01:32:38Z
x-okfit-integrity:
  generated:
    body: 67f412a7d5770f85
  verified:
    by: human:spencer
    at: 2026-12-28T16:40:24Z
    content: c9fde3e0508fb800
verified:
  - by: human:spencer
    at: 2026-12-28T16:40:24Z
---

# Per-module declarations are the kit default

## Context

`effected package build` can lay a package's published declarations out in two ways, chosen by [`declarations`](../interfaces/effected-toml.md#declarations-one-file-per-entry-or-per-module):

- `"rollup"` bundles one self-contained `.d.ts` per entry.
- `"modules"` writes one `.d.ts` per source module, and each entry imports the ones it needs.

Under a rollup, two entries that reach one type each carry a copy of it. An entry that only re-exports, by name, names the index exports is the exception: it is a stub that imports them, when both build in one partition and the index has no `export * from`. The copies cost twice:

- **The copies are different types.** TypeScript refuses one copy of a class for the other when the class has a private member, so a value made through one entry does not fit a signature of another. [cli-kit's `./ui`](ui-declarations-reference-the-root-by-name.md) hit this first, and ten packages came to carry a self-name external and a scoped suppression to avoid it.
- **The copies are large.** A consumer's subpath whose types came from its main entry carried about 8,000 lines of the main entry's declarations, and the consumer dropped the subpath.[^issue-1780]

The kit is also moving to a public entry per module. In an unpublished design spike, `github-actions` built with 39 entries took 93.8 s with a rollup per entry, against 9.3 s with the entries it has. Those two timings come from that spike and are not a measurement of the kit: [the build-time measurement](../measurements/per-module-declarations-build-time.md) has the kit's own.

## Decision

**The root `effected.toml` sets `declarations = "modules"`, so every kit package publishes one `.d.ts` per source module.**[^root-config] A type two entries reach is declared once, in its own module, and both entries name that declaration.[^modules-e2e]

**The bundler's own default stays `"rollup"`.**[^build-config] The kit's config is the kit's, and a package outside the kit reads none of it. `"modules"` refuses builds that `"rollup"` accepts: one that inlines another package, two export keys over one source file, and declarations that name a package the manifest does not declare.[^bundler][^declaration-pass] A changed default would turn those builds red, and the new layout was to reach consumers in an ordinary, non-breaking release.

**A package that inlines another package sets `"rollup"` itself.** A tree with one file per module of the package's own has nowhere to put another package's declarations. Two packages do:

- [`@effected/plugin`](../modules/plugin.md) inlines the tool and everything under it.[^plugin-config]
- [`@effected/pnpm-plugin-effected`](../modules/pnpm-plugin-effected.md) bundles what it imports into the one file pnpm loads.[^pnpm-plugin-config]

Both also set `pureCalls = false`, for the reasons their configs give.

## Alternatives rejected

- **Keep a rollup per entry.** It is self-contained, and it can inline another package. It also declares a shared class again in each entry whose signatures name it, and its build grows with the number of entries. The workaround was carried by hand in each package that needed it: a type import of the package's own name, that name in `dtsExternals`, a suppression scoped to the entry, and a test over the built file to show the suppression hid nothing.
- **One rollup over all entries, sharing a chunk.** The issue suggested it.[^issue-1780] Rolldown puts the shared declarations in a sibling file named by a content hash, and neither which modules land in it nor its name is the same from one build to the next. Two builds of one source then publish different bytes, and the API model changes with them, which is why the rollup runs one build per entry.[^declaration-pass]
- **Make `"modules"` the bundler's default.** See the Decision: it would refuse builds that pass today outside this repository.

## Consequences

- **No kit package needs `dtsExternals` or an entry-scoped `ae-forgotten-export` suppression.** The ten that had them build from the root config alone. Their self-name type imports remain in source and do no harm: the emitted declaration imports the root's module by a relative path.
- **The published package has many more, smaller declaration files.** [The build-time measurement](../measurements/per-module-declarations-build-time.md) has the counts, the bytes and the build times, and what they do not show.
- **API Extractor reads the published files themselves,** so there is no second `declarations/` tree, and a diagnostic carries a source position. It reports the layout as if it were a fault, a type one entry names and another exports being forgotten, so `issues.json`'s `suppressed` bucket is larger. A type no entry exports is still an error under CI.
- **The build checks `{@link}` targets itself,** because API Extractor cannot follow one through a module exported as a namespace. The message differs from API Extractor's own; see [the link check](../modules/bundler.md#links-checked-against-the-finished-model).
- **A dual package's `.cjs` is one file per module,** because the declaration pass writes no JavaScript in this mode.
- **A package that starts to inline another one sets `declarations = "rollup"`** in its own `effected.toml`, and takes the self-name external with it if two of its entries share a class.

[^root-config]: `effected.toml`, the workspace root's `[package.build]` table.
[^plugin-config]: `packages/plugin/effected.toml`: `declarations = "rollup"`, `bundle` and `bundledPackages`.
[^pnpm-plugin-config]: `packages/pnpm-plugin-effected/effected.toml`: `declarations = "rollup"` and `bundleNodeModules = true`.
[^issue-1780]: <https://github.com/effected-dev/effected/issues/1780>
[^declaration-pass]: `packages/bundler/src/passes/build-target-groups.ts`: the comment on per-entry rollups, the per-module pass, and its refusal of an undeclared package's types.
[^build-config]: `packages/bundler/src/config/BuildConfig.ts`: `DeclarationsMode` and the key's decoding default.
[^bundler]: `packages/bundler/src/Bundler.ts`: `validateDeclarations` and `assertOneKeyPerSource`.
[^modules-e2e]: `packages/bundler/__test__/e2e/declarations-modules.e2e.test.ts`.
