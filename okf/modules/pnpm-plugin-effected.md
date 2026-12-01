---
type: Module
title: pnpm-plugin-effected
description: "The kit's companion pnpm config dependency: it serves consumers two catalogs, effected (the Effect family at its exact pins and every @effected/* package at its next release) and effected:build (the kit's build chain and toolchain), each with a :peers twin floored to the minor for peerDependencies, and locks the Effect family as exact versions with overrides scoped to the kit's own edges."
status: stable
x-okfit-kind: package
resource: ../../packages/pnpm-plugin-effected
tags:
  - release
  - architecture
sources:
  - id: savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The one declared effected catalog and its effect and tsgo families"
  - id: pnpmfile
    resource: ../../packages/pnpm-plugin-effected/src/pnpmfile.ts
    title: "The generated updateConfig, re-exported; it serves every catalog, the :peers twins included"
  - id: index
    resource: ../../packages/pnpm-plugin-effected/src/index.ts
    title: "The exported catalogs map: effected and effected:build"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "Membership, the exact Effect-family entries and families, the owner-scoped pins, the allowed-versions rules and the one consumer catalog"
generated:
  by: "okfit/claude-code"
  at: 2026-12-01T01:21:51Z
x-okfit-integrity:
  generated:
    body: 5a0d25610e915c9a
---

# pnpm-plugin-effected

## Purpose

`@effected/pnpm-plugin-effected` is the kit's [companion](../glossary/companion-package.md) package: published and installable, but not a library. It is a pnpm **config dependency** (installed through `configDependencies`, not as a normal dependency) that centralizes the versions a consumer builds against. Installing it gives a workspace two catalogs, `effected` for what code runs on and `effected:build` for what it builds with, and a set of `overrides` that pin the Effect family on the kit's own edges.

Nothing can depend on this package, since there is nothing to import and nothing to call, so tier does not apply. It publishes with the kit on the release gate like every other package. **Installing it is optional for the consumer**, who can pin Effect by hand, but shipping it is not optional for the release.

It replaces `@effected/pnpm-plugin-effect` and continues that package's version line; the old name gets no further release. Why one catalog, and why the rename came with it: [consumers see one catalog](../decisions/consumer-catalog-fold.md). Why it is also declared as one: [the one declared effected catalog](../decisions/one-declared-effected-catalog.md). Why the build chain is a second, visible catalog: [the effected build catalog](../decisions/effected-build-catalog.md).

## What a consumer sees

Two catalogs, each with a `:peers` twin. The runtime one, `effected`, is used in `dependencies` and `devDependencies`; its twin `effected:peers`, with every range floored to its minor (`~4.<minor>.0`, `^0.<minor>.0`), is used in `peerDependencies`:

- `effect` and every `@effect/*` satellite at one exact version (`4.<minor>.<patch>`), and `@effect/tsgo` exact on its own 0.x line. The literal authors them exact, as members of a locked family, so the served value is the literal's. A consumer's `catalog:effected` dependency is the only lock on the `effect` the kit runs against: pnpm never applies an override to a peer edge, and every kit package peers `effect`. Why: [the Effect family is a locked family](../decisions/effect-family-lock.md).
- Every publishable `@effected/*` package but this one, each at the version it will next publish, with a caret.

The second, `effected:build`, holds the build chain `effected package build` runs (`tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`) and the toolchain a package builds against (`typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `@rsbuild/core`), at the ranges silk's `build` catalog carried when the kit took it over. See [the build catalog](#the-build-catalog).

`pnpm pack` writes a `catalog:` specifier as the served catalog's value. So a consumer peer written as `catalog:effected:peers` publishes the floored range, and one written as `catalog:effected` publishes the exact Effect-family pin, which would hold every consumer of that library to one patch. Probed 2026-11-10 against the built pnpmfile: a package with `effect` at `catalog:effected` in `dependencies` and `catalog:effected:peers` in `peerDependencies` packed `4.1.3` and `~4.1.0`; the same peer spelled `catalog:effected` packed `4.1.3`.

**A consumer's own `catalogs.effected` block wins over the served one.** A repository whose `pnpm-workspace.yaml` still carries the block an earlier `rolldown-pnpm-config export` wrote keeps its old values until it re-exports the catalogs or deletes the block. The upgrade ledger carries that instruction to consumers.

`src/pnpmfile.ts` produces this view. It re-exports the generated `updateConfig` unchanged, whose merge lets a consumer's own entries win.[^pnpmfile] The hook once deleted both `:peers` twins, which left consumers spelling peers `catalog:effected`; that became a defect once the family was served exactly, and the twins are now served. `src/index.ts` exports all four catalogs as `catalogs`.[^index] `__test__/catalog.test.ts` asserts that the built hook serves those four catalogs, that `effected:peers` floors `effect` to the pinned version's minor, that `effected` carries both the Effect family and the kit, that `effected:build` carries the build chain, and that each family member is served at its exact literal version, the one its owner-scoped override pins.[^catalog-test]

## What it declares

`lib/build/pnpm-config.plugin.ts` **declares** two catalogs through `rolldown-pnpm-config`'s `PnpmConfigPlugin`, `effected` and `effected:build`, and their entries' `peer` fields emit `effected:peers` and `effected:build:peers` twins.[^savvy-build] This section is about `effected`; the build chain has [its own section](#the-build-catalog). Each entry is `{ dependency, peer: { value, strategy }, source? }` (the `rolldown-pnpm-config` 4.x shape), and the literal stays inline at the call site, because the `upgrade` CLI finds it by statically walking that argument. See [the effected catalog literal](../models/effected-catalog-literal.md) for its shape.

The catalog holds two halves, and the test reads each one by name prefix.[^catalog-test] The Effect family is locked and the kit is not; the `families` block's member globs draw that line inside the one catalog (see [the family overrides](#the-family-overrides)).

- **The Effect family**: `effect` and its satellites at `dependency: "4.<minor>.<patch>"`, `peer: { value: "~4.<minor>.0", strategy: "lock-minor" }`, all members of the `effect` family (`members: ["effect", "@effect/*"]`, `exclude: ["@effect/tsgo"]`, `owners: ["@effected/*"]`); `@effect/tsgo` exact on its own 0.x line with a `^0.<minor>.0` peer, alone in a `tsgo` family with no owners. A member moves only through `upgrade --family`. `__test__/catalog.test.ts` reads the families off the literal and requires every member exact at `effect`'s version with its floored peer, and tsgo exact on its own line.[^catalog-test]
- **The kit**: every publishable kit package but one, object form, `strategy: "lock-minor"`, `source: "workspace"`, holding next-release versions. `@effected/pnpm-plugin-effected` is deliberately absent: see [the plugin is never in its own catalog](../decisions/plugin-never-in-its-own-catalog.md). Membership is `publishConfig.access === "public"`, never `private === false`: see [the publishability-signal convention](../conventions/publishability-signal.md). What next-release versions imply: [the effected catalog holds next-release versions](../decisions/catalog-holds-next-release-versions.md). Keeping it current is automated: [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md).

The catalog carries no entries for packages Effect v4 absorbed into core (`@effect/platform`, `@effect/cluster`, `@effect/rpc`, `@effect/sql`, `@effect/workflow`, `@effect/experimental`). That absence is the removal signal: a lookup that finds nothing means the package no longer exists on the v4 line. The suffixed packages that still ship (`@effect/platform-node`, the `@effect/sql-*` drivers) stay. The retired v3 interop pair must not come back: [effect3 catalogs are retired](../decisions/effect3-catalogs-retired.md).

## The build catalog

`effected:build` follows the same entry shape (`dependency`, `peer: { value, strategy }`), with no `source` and no family: every member resolves from the registry. Three rules hold it apart from `effected`:

- **It derives no override.** It declares no family, so nothing generates one. The test asserts no override targets a build-chain package.[^catalog-test]
- **The catalog sync never moves it.** `rolldown-pnpm-config sync` moves only `source: "workspace"` entries, and the build chain has none. Build-chain entries move only through `pnpm:up`. See [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md).
- **It names nothing from the kit or the Effect family**, which belong to `effected`.

`rolldown-plugin-dts` sits at `^0.30.0`, the line tsdown asks for itself; the kit adds no `tsdown>rolldown-plugin-dts` override. The plugin also declares one hand-written `peerDependencyRules.allowedVersions` rule, `tsdown>typescript`, because tsdown's `typescript` peer admits no 7.1 prerelease and the catalog holds `typescript` at one. Its value is silk's for the same key, so the two plugins never disagree on it. Why: [the effected build catalog](../decisions/effected-build-catalog.md).

The chain's install settings came with it from silk, each at silk's value for the same key:

- **`minimumReleaseAgeExclude`** adds `@effected/*`, `@rolldown/*`, `@oxc-project/*`, `@typescript/*`, `@rspack/*` and every package the `effected:build` catalog names, beside the Effect family's three patterns.
- **`publicHoistPattern`** hoists `typescript`, `tsx`, `@types/node`, `@types/react` and `@types/react-dom` beside the carrier. The plugin installs them, and makes them reachable from every workspace package.
- **`allowBuilds: { esbuild: true }`** covers tsx's esbuild postinstall, the closure's only install script.

Both merge cleanly with silk's copy: lists union to one entry, and equal map values raise no divergence warning. The `settings that came with the build chain` describe in `__test__/catalog.test.ts` pins each entry, the merge with a consumer's own value and the merge with silk's, with a divergent value as its control.[^catalog-test] The quarantine value, `strictDepBuilds`, `blockExoticSubdeps`, and `ignoreMissing` stay with silk. The decision gives the reason for each.

## The carrier hoist

The plugin's `publicHoistPattern` includes `@effected/plugin`, so the `effected` and `effected-mcp` bins of the [carrier](plugin.md) reach the workspace root. A packed-install e2e showed it matters only when a leaf workspace package declares the carrier; a root devDependency's bin already resolves. The catalog lists the tool's packages with the rest of the kit, and the recommended consumer install is `"@effected/plugin": "catalog:effected"` as a root devDependency.

## How this repository consumes it

This repository does not install the plugin as a config dependency. `pnpm pnpm:export` writes all four declared catalogs (`effected`, `effected:peers`, `effected:build`, `effected:build:peers`) into the root `pnpm-workspace.yaml` directly, so the hook never runs here. The exported `effected` block carries the exact family versions, and `effected:peers` the floored tildes. The workspace's manifests write the same catalog names a consumer does: `catalog:effected` for a dev or runtime dependency and `catalog:effected:peers` for a peer, and `catalog:effected:build` / `catalog:effected:build:peers` for the build chain, so the kit's published `effect` peer is the floored `~4.<minor>.0`. Internal `@effected/*` edges stay `workspace:*` or `workspace:^`, never the catalog. The export never deletes a catalog the plugin stopped declaring: [the export keeps removed catalogs](../gotchas/export-keeps-removed-catalogs.md).

## The family overrides

The plugin publishes a pnpm `overrides` block, which a consumer's install applies. A consumer's own value for the same selector wins.

None of it is authored. The `effect` family's `owners: ["@effected/*"]` makes `rolldown-pnpm-config` emit one `"@effected/*><member>": "<version>"` entry per member at build time, `effect` and every satellite at the one exact version. Each pins the kit's own regular dependency edges on the family, never the consumer's whole graph: an unrelated package's own `effect` copy is left alone, and the `tsgo` family, having no owners, emits none. The member globs do not cross the scope `/`, so no `@effected/*` entry joins a family and the kit is never an override's target, which `__test__/catalog.test.ts` asserts, together with the served `overrides` being these pins and nothing else.[^catalog-test] Why this shape, and what consumers lost with the graph-wide pins: [the Effect family is a locked family](../decisions/effect-family-lock.md).

The plugin once also authored two parent-scoped `@effect/platform-node@4.0.0-rc.11x>@effect/platform-node-shared` entries for tools built on an Effect release candidate. They were removed; a consumer still running such a tool writes the pairing override itself, in the `overrides` bridge shape from [one resolved effect copy](../conventions/one-resolved-effect-copy.md).

## The allowed-versions rules

`peerDependencyRules.allowedVersionsFromCatalogs` (`catalog: "effected"`, `peer: "effect"`, `prefix: null`) derives a version-qualified `"<satellite>@<version>>effect": "<version>"` rule for every exact entry of the catalog but `effect` itself. Every `@effect/*` entry is exact, so the built pnpmfile carries one rule per satellite, tsgo included; the kit's caret entries get none. The authored `tsdown>typescript` rule sits beside them. `__test__/catalog.test.ts` asserts that table exactly.[^catalog-test] The rules only suppress peer reporting; they never change resolution.

## Maintainer workflows

Three root scripts drive catalog maintenance and are **user-run only**. They rewrite this package's `lib/build/pnpm-config.plugin.ts` and the root `pnpm-workspace.yaml`, which moves resolution on the next install. `pnpm pnpm:up` runs the `upgrade` CLI interactively over `lib/build/pnpm-config.plugin.ts` and recomputes each peer floor, `pnpm pnpm:export` writes the catalogs and overrides into `pnpm-workspace.yaml`, and `pnpm pnpm:preview` shows the result without writing. Every Effect move goes through [advance the effect pin](../runbooks/advance-the-effect-pin.md), which moves the family with `pnpm:up --family effect` (or a version picked in its table), re-pins `.repos/effect` in the same commit, and releases the kit with it.

The two `catalog:` scripts are a different class, and **agents may run them**: `pnpm catalog:check` writes nothing, and `pnpm catalog:sync` writes only `lib/build/pnpm-config.plugin.ts`, the running-list changeset `.changeset/catalog-sync.md`, the derived `.changeset/breaking-floor-<pkg>.md` files and the gitignored commit message, and CI runs them on the changesets release PR. See [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md). The sync moves only the kit's `source: "workspace"` entries: never the Effect family, which is locked, and never `effected:build`.

## Relationship to the peer discipline

These catalogs are the mechanism behind the kit's peer-dependency discipline. The root `pnpm-workspace.yaml` sets exactly one resolver-relevant key, `autoInstallPeers: true`: no `dedupePeerDependents`, no `dedupeDirectDeps`, no `.npmrc`. This package declares **no** `effect` devDependency, and that absence is deliberate, because it ships and tests no `effect`-importing code. The devDependency it once carried steered the resolver to bind the bundler's `@effected/*` peers to the workspace's `effect`. Once the build toolchain carried its own `effect`, that steering inverted and leaked the workspace's copy into the toolchain's peers. Do not reintroduce it.

[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^pnpmfile]: `packages/pnpm-plugin-effected/src/pnpmfile.ts`
[^index]: `packages/pnpm-plugin-effected/src/index.ts`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
