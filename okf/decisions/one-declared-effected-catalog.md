---
type: Decision
title: The plugin declares one catalog, effected, and locks only the Effect family by member pattern
description: "lib/build/pnpm-config.plugin.ts declares a single effected catalog (plus its effected:peers twin) holding the Effect family and the kit; the catalog's families select the Effect family with member globs, so no @effected/* package is ever locked or an override's target, and this repository's own manifests write catalog:effected like a consumer's."
status: stable
tags:
  - deps
  - release
  - dx
sources:
  - id: savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The one effected catalog and its families block"
  - id: pnpmfile
    resource: ../../packages/pnpm-plugin-effected/src/pnpmfile.ts
    title: "The generated updateConfig, re-exported; it serves every catalog, the :peers twins included"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "The kit and Effect-family describes, and the no-kit-pin assertion in the overrides describe"
  - id: sync-script
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The sync block's members.scope counts only @effected/* names"
  - id: upstream-include
    resource: https://github.com/spencerbeggs/rolldown-pnpm-config/issues/277
    title: "overridesFromCatalogs include patterns, released in rolldown-pnpm-config 2.3.0"
  - id: families
    resource: https://github.com/spencerbeggs/effected/issues/1497
    title: "rolldown-pnpm-config 4.0.0 replaces overridesFromCatalogs with catalog families"
  - id: workspace-yaml
    resource: ../../pnpm-workspace.yaml
    title: "The root workspace's effected and effected:peers catalogs"
generated:
  by: "okfit/claude-code"
  at: 2026-12-01T02:02:17Z
verified:
  - by: human:spencer
    at: 2026-11-01T21:41:54Z
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-11-10T00:32:33Z
  - by: human:spencer
    at: 2026-11-10T04:41:33Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
x-okfit-integrity:
  generated:
    body: 476a314b5ff041e8
  verified:
    by: human:spencer
    at: 2026-12-02T00:23:24Z
    content: 3fe58b1c3cfa7d98
---

# The plugin declares one catalog, effected, and pins only the Effect family by include pattern

**Amended.** The plugin briefly declared a second catalog, `effected:build`, for the kit's build chain. [The build chain is folded into the effected catalog](build-chain-catalog-fold.md) put the chain back: `effected` is again the only declared catalog, holding the Effect family, the kit and the build chain, and the Effect family and the kit are still never split.

## Context

[Consumers already saw one catalog](consumer-catalog-fold.md), but the plugin still declared two, `effect` and `effected`, each with a `:peers` twin, and its hook folded `effect` into `effected`. The split existed for one reason: `overridesFromCatalogs` could filter members only by an exact-name `exclude`, so a merged declaration would have had to list every kit package as an exclusion to keep the kit out of the graph-wide pins. `rolldown-pnpm-config` 2.3.0 added an `include` filter that takes glob patterns, which removed that reason.[^upstream-include]

## Decision

`lib/build/pnpm-config.plugin.ts` declares **one** catalog, `effected`: the Effect family (`effect`, every `@effect/*` package, `@effect/tsgo` included) followed by every publishable `@effected/*` package except the plugin itself. Its `peer` fields emit the `effected:peers` twin.[^savvy-build]

The family is selected inside the one catalog by its `families` block: an `effect` family with `members: ["effect", "@effect/*"]`, `exclude: ["@effect/tsgo"]` and `owners: ["@effected/*"]`, and a one-member `tsgo` family. `rolldown-pnpm-config` 4.0.0 replaced the `overridesFromCatalogs` directive that once drew this line with these families.[^families] A glob's `*` does not cross the scope `/`, so no `@effected/*` name joins a family; `exclude` wins over `members`, and a member glob that matches no entry fails the build rather than silently locking nothing. What the families lock and pin: [the Effect family is a locked family](effect-family-lock.md). `peerDependencyRules.allowedVersionsFromCatalogs.catalog` names `effected` too.

The hook no longer folds. `src/pnpmfile.ts` first deleted only `effected:peers` from what pnpm saw, so a consumer saw one runtime catalog, `effected`. It now re-exports the generated `updateConfig` unchanged and serves `effected:peers` too: once the served catalog named the Effect family exactly ([the locked effect family](effect-family-lock.md)), a consumer peer spelled `catalog:effected` packed an exact version, so consumers spell peers `catalog:effected:peers`, as this repository does.[^pnpmfile]

This repository uses the same names a consumer does, in the same fields. `pnpm pnpm:export` writes `effected`, `effected:peers` and `effected:exact` into the root `pnpm-workspace.yaml`,[^workspace-yaml] and every workspace manifest writes `catalog:effected` for a dev or runtime dependency and `catalog:effected:peers` for a peer. The kit's published `effect` peer stays floored to the minor.

## The guarantee

The kit is never locked or pinned. A kit package added to the catalog joins no family, because it matches no member glob, and `@effected/*` appears in an override only as the owner, the selector's parent. `__test__/catalog.test.ts` asserts that no override targets an `@effected/*` package, that no kit package is in a family, and that the catalog holds nothing but the Effect family and the kit, so a widened family or a stray entry fails the suite.[^catalog-test] The sync script's membership check counts only `@effected/*` names, because the family entries in the same catalog are not workspace membership.[^sync-script]

## Alternatives rejected

- **Keep the split declarations and the fold.** It worked, but it kept a second catalog name in this repository that no consumer could write, and a fold step whose only purpose was to undo the split.
- **Merge with an exhaustive `exclude`.** Every new kit package would have needed a second edit there, and a missed one would have pinned that package across every consumer graph.

## Consequences

- **A removed catalog has to be deleted from `pnpm-workspace.yaml` by hand.** `pnpm:export` keeps catalogs the plugin no longer declares; see [the export keeps removed catalogs gotcha](../gotchas/export-keeps-removed-catalogs.md).
- **`catalog:effect` and `catalog:effect:peers` no longer resolve in this repository**, as they already did not for a consumer.

The module: [pnpm-plugin-effected](../modules/pnpm-plugin-effected.md).

[^families]: <https://github.com/spencerbeggs/effected/issues/1497>
[^upstream-include]: <https://github.com/spencerbeggs/rolldown-pnpm-config/issues/277>
[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^pnpmfile]: `packages/pnpm-plugin-effected/src/pnpmfile.ts`
[^workspace-yaml]: `pnpm-workspace.yaml`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
[^sync-script]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts` — the `sync` block, `members.scope: "@effected/*"`
