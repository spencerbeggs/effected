---
type: DataModel
title: The effected catalog literal
description: "The inline PnpmConfigPlugin call in lib/build/pnpm-config.plugin.ts declaring the one effected catalog, holding the Effect family and the kit, that the catalogs, the derived family pins and the allowed-versions table are generated from."
status: stable
resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
tags:
  - release
  - architecture
generated:
  by: "okfit/claude-code"
  at: 2026-12-01T02:02:17Z
x-okfit-integrity:
  generated:
    body: 5333d7e206fe8288
---

# The effected catalog literal

## Shape

`packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts` calls `PnpmConfigPlugin({ ... })`
with a `catalogs` object carrying one declared catalog, `effected`, which
generates an `effected:peers` twin from its `peer` fields; see [the one
declared effected catalog](../decisions/one-declared-effected-catalog.md).
Its `packages` map holds one entry per package name: the Effect family
first, then the kit, then the build chain (npm entries in no family, which
`pnpm:up` moves and the sync never does; see [the build chain is folded
into the effected catalog](../decisions/build-chain-catalog-fold.md)). Every entry is an object of the `rolldown-pnpm-config`
4.x shape: `dependency` (the version the catalog installs, or for a kit
package its next-release version) and `peer: { value, strategy }` (the
input the peer-floor computation reads, which becomes the `:peers` twin's
value, and the strategy that recomputes it). Every Effect-family and kit
peer uses `"lock-minor"`; a build-chain peer uses `"lock"` or
`"lock-minor"`. Each `effect` and `@effect/*` entry's `dependency` is the
one exact version `effect` names (`4.<minor>.<patch>`) and its peer is
`~4.<minor>.0`; `@effect/tsgo` is exact on its own 0.x line with a
`^0.<minor>.0` peer. On a kit entry `"lock-minor"` floors each peer's
patch. Kit entries additionally carry `source: "workspace"`, which puts
them in the sync's hands and resolves the version from this workspace.

The catalog's `families` block locks the Effect entries: an `effect`
family (`members: ["effect", "@effect/*"]`, `exclude: ["@effect/tsgo"]`,
`owners: ["@effected/*"]`) and a one-member `tsgo` family. Members must be
exact and are skipped by `upgrade --yes` and by `sync`; see [the Effect
family is a locked family](../decisions/effect-family-lock.md).

The `effect` family's owners generate the only overrides, one
`"@effected/*><member>": "<version>"` per member, scoped to the kit's own
edges and never graph-wide; the literal authors no `overrides` block. See
[the family overrides](../modules/pnpm-plugin-effected.md#the-family-overrides).

Beside `catalogs`, `peerDependencyRules.allowedVersions` holds one
authored rule, `tsdown>typescript`; no rule is derived from the catalog.

## What derives from it

`rolldown-pnpm-config export` reads this literal and writes the root
`pnpm-workspace.yaml`'s `effected` and `effected:peers` catalogs and the derived
`peerDependencyRules.allowedVersions` table. `rolldown-pnpm-config
upgrade` (the CLI behind [`catalog:sync` /
`catalog:check`](../interfaces/catalog-sync-cli.md)) reads and rewrites
the kit's entries in place, resolving each `source:
"workspace"` package's next-release version. It skips the Effect-family entries,
which are locked: only `upgrade --family effect` (or `--family tsgo`), the
user's `pnpm pnpm:up`, moves them, each to its newest version within its
breaking line (the major on 4.x). It never rewrites `overrides`. The published package's `catalogs` export and `hooks` are
built from this same literal, and a consumer sees the `:peers` twin
too: the plugin's `updateConfig` serves `effected` (the Effect family
at its exact versions) and `effected:peers` (the floored ranges the `peer`
fields produce), and `catalogs` exports both; see
[one declared effected catalog](../decisions/one-declared-effected-catalog.md).

## What breaks if an entry is wrong

An Effect-family entry with the wrong `range` or `peer` moves
every `@effected/*` package's devDependency range or advertised peer
away from the release the kit builds and tests against, and a `range`
that resolves outside the tag `.repos/effect` is pinned to lets the
vendored source describe a surface that is not installed. A satellite
`range` ahead of `effect`'s own pairs a satellite with a core it was not
built for, which dies at import; `__test__/catalog.test.ts` fails when any
4.x entry differs from `effect`, and the derived family pins hold every
consumer graph to that one version — see [the effect family is pinned by
overrides derived from the catalog](../decisions/effect-overrides-derived-from-catalog.md).
A non-exact `range` also changes the allowed-versions table: the
generator emits a rule only for an exact entry. A kit package missing
from the catalog entirely is invisible to `rolldown-pnpm-config
upgrade`, which walks the literal and can only report on packages it
already names — see [the catalog:sync / catalog:check
CLI](../interfaces/catalog-sync-cli.md) for how the sync script's own
membership computation catches that gap instead. A kit entry with a stale
`range` — one that was bumped only as a dependency
ripple and never wrote its own changeset — makes a consumer's resolved
`@effected/*` range look satisfied while actually excluding the release
that motivated the bump; see [the effected catalog holds next-release
versions](../decisions/catalog-holds-next-release-versions.md).

## Why it must stay inline

`rolldown-pnpm-config upgrade`'s CLI finds the catalog by statically
walking the `PnpmConfigPlugin(...)` call argument for
`.catalogs.<name>.packages`. Hoisting the literal into an exported
`const` makes it invisible to that static walk. Importing the module would
run the plugin factory, so a test does not import it either — the package's own `__test__/catalog.test.ts` reads the source
text the same way the CLI does, which is why that parsing approach exists
at all rather than importing a value.

## Why the plugin never appears in its own catalog

See [the plugin is never in its own catalog](../decisions/plugin-never-in-its-own-catalog.md).
