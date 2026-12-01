---
type: Decision
title: The build chain is folded into the effected catalog, so a consumer sees one catalog
description: "lib/build/pnpm-config.plugin.ts declares one catalog, effected, holding the Effect family, the kit and the build chain (tsdown, rolldown, rolldown-plugin-dts, API Extractor, TSDoc, typescript, @types/node, tsx, React and ink) as npm entries in no family; effected:build and effected:build:peers are gone, so manifests write catalog:effected and catalog:effected:peers for the chain too, allowedVersionsFromCatalogs is removed, and the chain's install settings and tsdown>typescript rule stand as before."
status: draft
x-okfit-supersedes: effected-build-catalog.md
tags:
  - deps
  - release
  - dx
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-11-30T00:00:00Z
    title: "Fold effected:build into effected and remove allowedVersionsFromCatalogs; the one-time consumer specifier rename is accepted"
  - id: issue-1497
    resource: https://github.com/spencerbeggs/effected/issues/1497
    title: "pnpm-plugin-effected: adopt rolldown-pnpm-config 4.0.0 catalog entries and families"
  - id: savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The one effected catalog with the build chain after the kit, and the sync block without a local gate"
  - id: index
    resource: ../../packages/pnpm-plugin-effected/src/index.ts
    title: "The exported catalogs map: effected and effected:peers"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "The build-chain describe, the allowed-versions rules and the one-catalog consumer view"
generated:
  by: "okfit/claude-code"
  at: 2026-12-01T02:02:17Z
x-okfit-integrity:
  generated:
    body: 097cc8b33bb606c4
---

# The build chain is folded into the effected catalog, so a consumer sees one catalog

## Context

[The effected build catalog](effected-build-catalog.md) gave the build chain a second consumer-visible catalog, `effected:build`, with its own `:peers` twin. It kept the chain apart from `effected` for three reasons: the chain must derive no override, the catalog sync must never move it, and the runtime catalog's rules should not reach it.

`rolldown-pnpm-config` 4.0.0 makes each of those a property of the entry, not of the catalog.[^issue-1497] An override comes only from a family's `owners`, so an entry in no family gets none. `sync` moves only `source: "workspace"` entries, so an npm entry never moves on the release PR. A second catalog no longer bought anything but a second name for consumers to learn. The same release's families also replaced what `allowedVersionsFromCatalogs` was for: the locked Effect family already serves every satellite at `effect`'s own version.

## Decision

`lib/build/pnpm-config.plugin.ts` declares one catalog, `effected`. Its build-chain entries follow the kit, as npm entries in no family, each keeping the dependency and peer it carried under `effected:build`: `tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`, `typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `ink` and `@rsbuild/core`.[^savvy-build] The owner ruled the fold and accepted the one-time consumer specifier rename.[^owner-ruling]

- **One specifier pair.** A manifest writes `catalog:effected` for a build-chain dependency and `catalog:effected:peers` for a build-chain peer, as for everything else. `catalog:effected:build` and `catalog:effected:build:peers` are no longer served, so a manifest still naming one fails the install.
- **`effected:exact` carries the chain too**, with operators stripped (`tsdown` `0.23.7`). Nothing reads a build-chain name there, and a tool package pins only the kit and `effect` through it.
- **`allowedVersionsFromCatalogs` is removed.** The only `peerDependencyRules.allowedVersions` rule served is the authored `tsdown>typescript`.
- **`src/index.ts` exports two catalogs**, `effected` and `effected:peers`.[^index]
- **The `sync` block declares no `local` gate.** The pre-push `sync --local` default compares every served catalog except the synced one and its `:peers` and `:exact` twins, and with the fold no other catalog is served. Naming `effected` there would fail every push between a release and the next `pnpm:export`, because the yaml's copy of a synced catalog lags by design.

The rest of [the effected build catalog](effected-build-catalog.md) stands unchanged: the chain derives no override, the sync never moves it, `rolldown-plugin-dts` stays on the `^0.30.0` line tsdown asks for, and the install settings that came with the chain from silk (`minimumReleaseAgeExclude`, `publicHoistPattern`, `allowBuilds`, the `tsdown>typescript` rule) are carried at silk's values.

`__test__/catalog.test.ts` asserts that the config declares only `effected`, that it holds only the Effect family, the kit and the build chain, that no family covers a build-chain entry and no override targets one, that the served `allowedVersions` is the one authored rule, and that the hook serves only `effected`, `effected:peers` and `effected:exact`.[^catalog-test]

## Alternatives rejected

- **Keep `effected:build`.** Its reasons are now properties of each entry, so the second catalog only cost consumers a second spelling.
- **Keep `allowedVersionsFromCatalogs`.** Its rules accepted satellites at the version the family already serves; the families replaced it.

## Consequences

- **Every consumer renames its build-chain specifiers once**: `catalog:effected:build` to `catalog:effected`, and `catalog:effected:build:peers` to `catalog:effected:peers`. The upgrade ledger carries the instruction.
- **A consumer's exported `pnpm-workspace.yaml` keeps the old catalogs** after a re-export, because the export never deletes a catalog the plugin stopped declaring ([the export keeps removed catalogs](../gotchas/export-keeps-removed-catalogs.md)). Delete `effected:build` and `effected:build:peers` by hand.
- **A build-chain move is still a deliberate `pnpm:up`**, never a sync, as before.

[^owner-ruling]: Conversation with the repository owner, 2026-11-30.
[^issue-1497]: <https://github.com/spencerbeggs/effected/issues/1497>
[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^index]: `packages/pnpm-plugin-effected/src/index.ts`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
