---
type: Decision
title: The Effect family is a locked family of exact versions with overrides scoped to the kit
description: "The effected catalog declares effect and every @effect/* satellite as one rolldown-pnpm-config family of exact versions, owned by @effected/*, plus a one-member tsgo family; the plugin serves those exact versions and pins them only on the kit's own regular-dependency edges (@effected/*>effect:prod), never graph-wide, peers stay floored to the minor under lock-minor, and the family moves only through the user's upgrade --family, never on the release PR's sync."
status: draft
x-okfit-supersedes: effect-overrides-derived-from-catalog.md
tags:
  - deps
  - compat
  - release
sources:
  - id: issue-1497
    resource: https://github.com/spencerbeggs/effected/issues/1497
    title: "pnpm-plugin-effected: adopt rolldown-pnpm-config 4.0.0 catalog entries and families"
  - id: upstream
    resource: https://github.com/spencerbeggs/rolldown-pnpm-config/pull/368
    title: "rolldown-pnpm-config 4.0.0: catalog entries, families and owner-scoped overrides"
  - id: peer-edge
    resource: "Measured on pnpm 12.24, recorded in issue 1497: pnpm never applies an override to a peer edge"
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-11-30T00:00:00Z
    title: "Remove the two release-candidate platform-node-shared overrides; they are noise now"
  - id: savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The effected catalog's families block and the exact Effect-family entries"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "The Effect family describe, the overrides describe and the allowed-versions describe, which asserts no rule is served"
generated:
  by: "okfit/claude-code"
  at: 2026-12-20T22:48:41Z
x-okfit-integrity:
  generated:
    body: 9e4bf9b16030f00a
---

# The Effect family is a locked family of exact versions with overrides scoped to the kit

## Context

Two decisions governed the Effect family before this one. [The effect catalog holds one minor](effect-catalog-minor-lock.md) gave every entry a tilde range (`~4.<minor>.<patch>`), so the unattended catalog sync could move a patch but never a minor. [The derived-overrides decision](effect-overrides-derived-from-catalog.md) derived one line-scoped `"<name>@^4.0.0": "<version>"` override per member through `overridesFromCatalogs`, which pinned every `effect` in a consumer's graph, including an unrelated package's own copy.

`rolldown-pnpm-config` 4.0.0 removes `overridesFromCatalogs` and fails the build when it is present. It replaces the directive with **families**: a locked set of catalog entries, each at one exact version, that `upgrade --yes` and `sync` skip.[^upstream] The rewrite also measured something the graph-wide pins had been papering over: pnpm never applies an override to a peer edge, and every `@effected/*` package peers on `effect`. So the `effect` the kit runs against was always the consumer's own `catalog:effected` value, and the graph-wide pin's reach beyond that was mostly over packages the kit does not own.[^peer-edge] [^issue-1497]

## Decision

The `effected` catalog declares two families.[^savvy-build]

- **`effect`**: members `effect` and `@effect/*`, excluding `@effect/tsgo`, with owners `@effected/*`. Every member's `dependency` is the one exact version `effect` itself names (`4.<minor>.<patch>`).
- **`tsgo`**: the single member `@effect/tsgo`, exact on its own 0.x line, with no owners. A family of one keeps it from moving unattended without overriding it anywhere.

Every member keeps its peer `{ value: "~4.<minor>.0", strategy: "lock-minor" }` (tsgo `^0.<minor>.0`), so the kit's published `effect` peer still admits every patch of the minor it was built on.

**The overrides are owner-scoped.** The `effect` family generates one `"@effected/*><member>:prod": "<version>"` override per member, which pins the kit's own regular dependency edges on the Effect family. Nothing is pinned graph-wide: an unrelated package's own `effect` copy is left alone, and tsgo gets no override at all. The plugin authors no `overrides` of its own: the two release-candidate `platform-node-shared` pairings it once carried were dropped with this change, on the owner's ruling that they had become noise.[^owner-ruling]

**The served catalog is exact by construction.** The literal now names the version the plugin serves, so there is no freeze step between the two. `effected:exact` still derives from `exact: true`, and agrees with the family by construction.

**`allowedVersionsFromCatalogs` is removed.** The family serves every satellite at `effect`'s own version, which is what the directive's per-satellite rules existed to accept, so the plugin served only the authored `tsdown>typescript` rule ([the build chain is folded into the effected catalog](build-chain-catalog-fold.md)). That rule went on 2026-12-20 with the stable TypeScript 7.1.2, so the plugin now serves [no peer rule at all](build-chain-catalog-fold.md#since-2026-12-20-no-peer-rule-is-served).

**The family moves only on request.** `sync` moves only `source: "workspace"` entries, and `upgrade --yes` and `--check` skip family members. A member moves through `rolldown-pnpm-config upgrade --family effect` (or `--family tsgo`), or a version picked in the interactive table. That is the user's `pnpm:up`, run through [advance the effect pin](../runbooks/advance-the-effect-pin.md).

`__test__/catalog.test.ts` reads the families off the literal and asserts each member exact at `effect`'s version with its floored peer, tsgo exact on its own line, the built pnpmfile's `overrides` equal to the owner-scoped pins and nothing else, and no `allowedVersions` rule served.[^catalog-test]

## Alternatives rejected

- **Keep the graph-wide pins with an authored `overrides` block.** 4.0.0 refuses a global authored override that contradicts a family member, and a hand-written block moves only by hand: the shape [the exact-lock decision](effect-catalog-locked-exact.md) already rejected.
- **Keep tilde ranges and no family.** A family requires exact members, and without one 4.0.0 derives no overrides at all. Exact versions also close the hole the freeze step patched: a served range let a consumer resolve a second, newer `effect`.
- **Fold `@effect/tsgo` into the `effect` family.** Its version line is 0.x, not the linked 4.x one, so one family would hold it to the wrong version.

## Consequences

- **A consumer loses the graph-wide Effect pins.** An unrelated dependency that brings its own `effect` now resolves its own copy, which pnpm may duplicate. Where that copy meets the kit at runtime, the consumer keeps one copy through its own `overrides`, as [one resolved effect copy](../conventions/one-resolved-effect-copy.md) describes.
- **No Effect version arrives unattended.** The release PR's sync no longer moves an Effect patch, so every Effect move, patch or minor, is a deliberate advance through the runbook and a plugin release.
- **`upgrade --family effect` moves within the major.** On a 4.x family the breaking line is the major, so `--yes --family effect` takes the newest `4.x`, a new minor included. A patch-only advance is a version picked in the interactive table.
- **A tool still built on an Effect release candidate loses its pairing fix.** Such a tool takes `@effect/platform-node-shared` with a caret, and a fresh resolve can pair it with a newer shared package built against a different `effect`, which crashed rc.117 tools at startup. A consumer that still runs one writes the parent-scoped `"@effect/platform-node@4.0.0-rc.<n>>@effect/platform-node-shared": "4.0.0-rc.<n>"` override itself.
- **A published kit built on an older minor is no longer moved onto the new one** by a graph-wide pin. Its own `~4.<minor>.0` peer is satisfied or warns, which is the stranding question [one resolved effect copy](../conventions/one-resolved-effect-copy.md) answers.

[^issue-1497]: <https://github.com/spencerbeggs/effected/issues/1497>
[^upstream]: <https://github.com/spencerbeggs/rolldown-pnpm-config/pull/368>
[^peer-edge]: Measured on pnpm 12.24, recorded in issue 1497.
[^owner-ruling]: Conversation with the repository owner, 2026-11-30.
[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
