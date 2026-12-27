---
type: Module
title: pnpm-plugin-effected
description: "The kit's companion pnpm config dependency: it serves consumers one catalog, effected (the Effect family at exact versions, every @effected/* package at its next release, and the kit's build chain and toolchain), with a :peers twin floored to the minor for peerDependencies and an :exact twin, and locks the Effect family as exact versions with overrides scoped to the kit's own edges."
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
    title: "The exported catalogs map: effected and effected:peers"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "Membership, the exact Effect-family entries and families, the owner-scoped pins, the build chain, the absence of any peer rule and the one consumer catalog"
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T18:03:48Z
x-okfit-integrity:
  generated:
    body: 6c6313eb59c6b30a
---

# pnpm-plugin-effected

## Purpose

`@effected/pnpm-plugin-effected` is the kit's [companion](../glossary/companion-package.md) package: published and installable, but not a library. It is a pnpm **config dependency** (installed through `configDependencies`, not as a normal dependency) that centralizes the versions a consumer builds against. Installing it gives a workspace one catalog, `effected`, for what code runs on and what it builds with, and a set of `overrides` that pin the Effect family on the kit's own edges.

Nothing can depend on this package, since there is nothing to import and nothing to call, so tier does not apply. It publishes with the kit on the release gate like every other package. **Installing it is optional for the consumer**, who can pin Effect by hand, but shipping it is not optional for the release.

It replaces `@effected/pnpm-plugin-effect` and continues that package's version line; the old name gets no further release. Why one catalog, and why the rename came with it: [consumers see one catalog](../decisions/consumer-catalog-fold.md). Why it is also declared as one: [the one declared effected catalog](../decisions/one-declared-effected-catalog.md). Why the build chain lives in it too: [the build chain is folded into the effected catalog](../decisions/build-chain-catalog-fold.md).

## What a consumer sees

One catalog, `effected`, used in `dependencies` and `devDependencies`. Its twin `effected:peers`, with every range floored to its minor (`~4.<minor>.0`, `^0.<minor>.0`), is used in `peerDependencies`, and `effected:exact` strips every operator. It holds three groups:

- `effect` and every `@effect/*` satellite at one exact version (`4.<minor>.<patch>`), and `@effect/tsgo` exact on its own 0.x line. The literal authors them exact, as members of a locked family, so the served value is the literal's. A consumer's `catalog:effected` dependency is the only lock on the `effect` the kit runs against: pnpm never applies an override to a peer edge, and every kit package peers `effect`. Why: [the Effect family is a locked family](../decisions/effect-family-lock.md).
- Every publishable `@effected/*` package but this one, each at the version it will next publish, with a caret.

- The build chain `effected package build` runs (`tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`) and the toolchain a package builds against (`typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `ink`, `@rsbuild/core`). See [the build chain](#the-build-chain).

`pnpm pack` writes a `catalog:` specifier as the served catalog's value. So a consumer peer written as `catalog:effected:peers` publishes the floored range, and one written as `catalog:effected` publishes the exact Effect-family pin, which would hold every consumer of that library to one patch. Probed 2026-11-10 against the built pnpmfile: a package with `effect` at `catalog:effected` in `dependencies` and `catalog:effected:peers` in `peerDependencies` packed `4.1.3` and `~4.1.0`; the same peer spelled `catalog:effected` packed `4.1.3`.

**A consumer's own `catalogs.effected` block wins over the served one.** A repository whose `pnpm-workspace.yaml` still carries the block an earlier `rolldown-pnpm-config export` wrote keeps its old values until it re-exports the catalogs or deletes the block. The upgrade ledger carries that instruction to consumers.

`src/pnpmfile.ts` produces this view. It re-exports the generated `updateConfig` unchanged, whose merge lets a consumer's own entries win.[^pnpmfile] The hook once deleted both `:peers` twins, which left consumers spelling peers `catalog:effected`; that became a defect once the family was served exactly, and the twins are now served. `src/index.ts` exports `effected` and `effected:peers` as `catalogs`.[^index] `__test__/catalog.test.ts` asserts that the built hook serves exactly `effected`, `effected:peers` and `effected:exact`, that `effected:peers` floors `effect` to the pinned version's minor, that `effected` carries the Effect family, the kit and the build chain, and that each family member is served at its exact literal version, the one its owner-scoped override pins.[^catalog-test]

## What it declares

`lib/build/pnpm-config.plugin.ts` **declares** one catalog through `rolldown-pnpm-config`'s `PnpmConfigPlugin`, `effected`; its entries' `peer` fields emit the `effected:peers` twin, and `exact: true` emits `effected:exact`.[^savvy-build] This section covers the Effect family and the kit; the build chain has [its own section](#the-build-chain). Each entry is `{ dependency, peer: { value, strategy }, source? }` (the `rolldown-pnpm-config` 4.x shape), and the literal stays inline at the call site, because the `upgrade` CLI finds it by statically walking that argument. See [the effected catalog literal](../models/effected-catalog-literal.md) for its shape.

The test reads the Effect family and the kit by name prefix, and the build chain by name.[^catalog-test] The Effect family is locked and nothing else is; the `families` block's member globs draw that line inside the one catalog (see [the family overrides](#the-family-overrides)).

- **The Effect family**: `effect` and its satellites at `dependency: "4.<minor>.<patch>"`, `peer: { value: "~4.<minor>.0", strategy: "lock-minor" }`, all members of the `effect` family (`members: ["effect", "@effect/*"]`, `exclude: ["@effect/tsgo"]`, `owners: ["@effected/*"]`); `@effect/tsgo` exact on its own 0.x line with a `^0.<minor>.0` peer, alone in a `tsgo` family with no owners. A member moves only through `upgrade --family`. `__test__/catalog.test.ts` reads the families off the literal and requires every member exact at `effect`'s version with its floored peer, and tsgo exact on its own line.[^catalog-test]
- **The kit**: every publishable kit package but one, object form, `strategy: "lock-minor"`, `source: "workspace"`, holding next-release versions. `@effected/pnpm-plugin-effected` is deliberately absent: see [the plugin is never in its own catalog](../decisions/plugin-never-in-its-own-catalog.md). Membership is `publishConfig.access === "public"`, never `private === false`: see [the publishability-signal convention](../conventions/publishability-signal.md). What next-release versions imply: [the effected catalog holds next-release versions](../decisions/catalog-holds-next-release-versions.md). Keeping it current is automated: [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md).

The catalog carries no entries for packages Effect v4 absorbed into core (`@effect/platform`, `@effect/cluster`, `@effect/rpc`, `@effect/sql`, `@effect/workflow`, `@effect/experimental`). That absence is the removal signal: a lookup that finds nothing means the package no longer exists on the v4 line. The suffixed packages that still ship (`@effect/platform-node`, the `@effect/sql-*` drivers) stay. The retired v3 interop pair must not come back: [effect3 catalogs are retired](../decisions/effect3-catalogs-retired.md).

## The build chain

The build-chain entries follow the kit inside `effected`, in the same entry shape (`dependency`, `peer: { value, strategy }`), with no `source` and in no family: every one resolves from the registry. Three rules hold them apart from the rest of the catalog:

- **They derive no override.** No family covers them, so nothing generates one. The test asserts that no family names a build-chain entry and no override targets one.[^catalog-test]
- **The catalog sync never moves it.** `rolldown-pnpm-config sync` moves only `source: "workspace"` entries, and the build chain has none. Build-chain entries move only through `pnpm:up`. See [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md).

`rolldown-plugin-dts` sits at `^0.31.3` with a `^0.31.0` peer, the line tsdown asks for itself; the kit adds no `tsdown>rolldown-plugin-dts` override. The plugin declares no `peerDependencyRules` at all: the catalog holds `typescript` at the stable `7.1.2`, which tsdown's own `typescript` peer (`^5.0.0 || ^6.0.0 || ^7.0.0`) admits, so the one hand-written `allowedVersions` rule it used to serve, `tsdown>typescript`, is gone, and the test asserts that the hook serves no rule and the source names no `peerDependencyRules`.[^catalog-test] `@savvy-web/pnpm-plugin-silk` may still declare that rule for its own packages; that is silk's. `@microsoft/api-extractor` still bundles its own TypeScript 6, so the two-compiler arrangement is unchanged. Why the chain sits here: [the build chain is folded into the effected catalog](../decisions/build-chain-catalog-fold.md).

The chain's install settings came with it from silk, each at silk's value for the same key:

- **`minimumReleaseAgeExclude`** exempts `@effected/*`, the entries the catalog serves exactly (the Effect family's three patterns and `typescript`) and the satellites a parent publishes with itself: `@rolldown/*`, `@oxc-project/*`, `@typescript/*`, `@rspack/*`, and `@microsoft/api-extractor-model` with three `@rushstack/*` packages. The build chain the catalog serves as a caret range (`tsdown`, `rolldown`, `rolldown-plugin-dts`, `@rsbuild/*`, `@microsoft/api-extractor`, `tsx`, `@types/node`, React, its types and `ink`) is not exempt. Exempt, a consumer's fresh resolve took a release hours old and then refused its new transitive dependency, which no exemption covered: `rolldown-plugin-dts` 0.30.4 pulled `yuku` 0.30.0 that way (#1525). Quarantined, the resolve falls back to the newest release past the window, and a `pnpm:up` of the chain waits out the window too.
- **`publicHoistPattern`** hoists `typescript`, `@effect/tsgo`, `tsx`, `@types/node`, `@types/react` and `@types/react-dom` beside the carrier. The plugin installs them, and makes them reachable from every workspace package.
- **`allowBuilds: { esbuild: true }`** covers tsx's esbuild postinstall, the closure's only install script.

Both merge cleanly with silk's copy: lists union to one entry, and equal map values raise no divergence warning. The `settings that came with the build chain` describe in `__test__/catalog.test.ts` pins each entry, the merge with a consumer's own value and the merge with silk's, with a divergent value as its control.[^catalog-test] The quarantine value, `strictDepBuilds`, `blockExoticSubdeps`, and `ignoreMissing` stay with silk. The decision gives the reason for each.

## The carrier hoist

The plugin's `publicHoistPattern` includes `@effected/plugin`, so the `effected` and `effected-mcp` bins of the [carrier](plugin.md) reach the workspace root. A packed-install e2e showed it matters only when a leaf workspace package declares the carrier; a root devDependency's bin already resolves. The catalog lists the tool's packages with the rest of the kit, and the recommended consumer install is `"@effected/plugin": "catalog:effected"` as a root devDependency.

## How this repository consumes it

This repository does not install the plugin as a config dependency. `pnpm pnpm:export` writes the served catalogs (`effected`, `effected:peers`, `effected:exact`) into the root `pnpm-workspace.yaml` directly, so the hook never runs here. The exported `effected` block carries the exact family versions, and `effected:peers` the floored tildes. The workspace's manifests write the same catalog names a consumer does: `catalog:effected` for a dev or runtime dependency and `catalog:effected:peers` for a peer, the build chain included, so the kit's published `effect` peer is the floored `~4.<minor>.0`. Internal `@effected/*` edges stay `workspace:*` or `workspace:^`, never the catalog. The export never deletes a catalog the plugin stopped declaring: [the export keeps removed catalogs](../gotchas/export-keeps-removed-catalogs.md).

## The family overrides

The plugin publishes a pnpm `overrides` block, which a consumer's install applies. A consumer's own value for the same selector wins.

None of it is authored. The `effect` family's `owners: ["@effected/*"]` makes `rolldown-pnpm-config` emit one `"@effected/*><member>:prod": "<version>"` entry per member at build time, `effect` and every satellite at the one exact version. Each pins the kit's own regular dependency edges on the family, never the consumer's whole graph: an unrelated package's own `effect` copy is left alone, and the `tsgo` family, having no owners, emits none. The member globs do not cross the scope `/`, so no `@effected/*` entry joins a family and the kit is never an override's target, which `__test__/catalog.test.ts` asserts, together with the served `overrides` being these pins and nothing else.[^catalog-test] Why this shape, and what consumers lost with the graph-wide pins: [the Effect family is a locked family](../decisions/effect-family-lock.md).

The plugin once also authored two parent-scoped `@effect/platform-node@4.0.0-rc.11x>@effect/platform-node-shared` entries for tools built on an Effect release candidate. They were removed; a consumer still running such a tool writes the pairing override itself, in the `overrides` bridge shape from [one resolved effect copy](../conventions/one-resolved-effect-copy.md).

## Maintainer workflows

Three root scripts drive catalog maintenance and are **user-run only**. They rewrite this package's `lib/build/pnpm-config.plugin.ts` and the root `pnpm-workspace.yaml`, which moves resolution on the next install. `pnpm pnpm:up` runs the `upgrade` CLI interactively over `lib/build/pnpm-config.plugin.ts` and recomputes each peer floor, `pnpm pnpm:export` writes the catalogs and overrides into `pnpm-workspace.yaml`, and `pnpm pnpm:preview` shows the result without writing. Every Effect move goes through [advance the effect pin](../runbooks/advance-the-effect-pin.md), which moves the family with `pnpm:up --family effect` (or a version picked in its table), re-pins `.repos/effect` in the same commit, and releases the kit with it.

The two `catalog:` scripts are a different class, and **agents may run them**: `pnpm catalog:check` writes nothing, and `pnpm catalog:sync` writes only `lib/build/pnpm-config.plugin.ts`, the running-list changeset `.changeset/catalog-sync.md`, the derived `.changeset/breaking-floor-<pkg>.md` files and the gitignored commit message, and the Savvy Web bot runs `catalog:sync` in the release pull request before the version step. See [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md). The sync moves only the kit's `source: "workspace"` entries: never the Effect family, which is locked, and never the build chain.

## Relationship to the peer discipline

These catalogs are the mechanism behind the kit's peer-dependency discipline. The root `pnpm-workspace.yaml` sets exactly one resolver-relevant key, `autoInstallPeers: true`: no `dedupePeerDependents`, no `dedupeDirectDeps`, no `.npmrc`. This package declares **no** `effect` devDependency, and that absence is deliberate, because it ships and tests no `effect`-importing code. The devDependency it once carried steered the resolver to bind the bundler's `@effected/*` peers to the workspace's `effect`. Once the build toolchain carried its own `effect`, that steering inverted and leaked the workspace's copy into the toolchain's peers. Do not reintroduce it.

[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^pnpmfile]: `packages/pnpm-plugin-effected/src/pnpmfile.ts`
[^index]: `packages/pnpm-plugin-effected/src/index.ts`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
