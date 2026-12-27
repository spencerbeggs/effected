---
type: Decision
title: The effected catalog holds next-release versions, and the publish order follows
description: The effected catalog literal resolves each package's next published version rather than its current registry version, which imposes the publish order changesets, catalog:sync, publish, kept by the Savvy Web bot running catalog:sync in the release pull request before the version step.
status: stable
tags:
  - release
  - ci
sources:
  - id: owner-releases
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-27
  - id: ci-version
    resource: ../../package.json
  - id: catalog-sync-script
    resource: npm:rolldown-pnpm-config@3.1.0
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T18:03:48Z
verified:
  - by: human:spencer
    at: 2026-10-09T16:29:07Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-31T19:39:48Z
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
x-okfit-integrity:
  generated:
    body: ede8ae9419516204
  verified:
    by: human:spencer
    at: 2026-12-02T00:23:24Z
    content: f34deebff15eb470
---

# The effected catalog holds next-release versions, and the publish order follows

## Context

`@effected/pnpm-plugin-effected` publishes an `effected` catalog that
consumers resolve their `@effected/*` version ranges from. That catalog
could, in principle, hold either the versions currently on the registry
or the versions the packages are about to publish next. The choice
determines when the catalog needs to be correct relative to a release in
flight.

## Decision

The `effected` catalog resolves what each package's **next published
version will be**, not what is currently on the registry. A pending
`patch` changeset moves that package's catalog entry up a patch with no
manifest edit anywhere — the catalog is a projection of the pending
changesets, not of `packages/*/package.json`.

This forces a strict publish ordering: **changesets → `catalog:sync` →
publish**. Consumers take their `@effected/*` ranges from the published
catalog, not from any manifest in this repository, which makes the sync
a release step rather than mere hygiene. Publishing a wave without
running `catalog:sync` first would leave the catalog naming the previous
versions, so a downstream consumer that unlinks its local overrides would
resolve a registry copy without the new API on ranges that still look
satisfied — green the whole way through and wrong only at the very end,
surfacing to that consumer as a missing export discovered in CI, one repo
removed from anything that could explain it.

The ordering is not a step to remember. The Savvy Web bot opens the
release pull request and runs `catalog:sync`[^catalog-sync-script] before
the version step (`ci:version`),[^ci-version] so the catalog move and the
versions land in the same commit, and `main` never names a version that is
not about to publish.[^owner-releases] Nobody runs `catalog:sync` by hand
ahead of a release.

`.changeset/**` counts as a real version source for this reason —
`packages/pnpm-plugin-effected/turbo.json` restates `$TURBO_ROOT$/.changeset/**`
as an input of its `build` task, because the
plugin's build reads versions from outside its own package directory and
turbo's defaults do not describe that dependency by default.

## Alternatives rejected

- **The catalog holds the current registry version**, updated only after
  each package's own release lands. Rejected because it reintroduces
  exactly the ordering hazard this decision exists to close: a consumer
  resolving the catalog mid-release would see stale ranges precisely
  during the window when the new versions are about to become available,
  with no mechanism forcing the catalog to update in step.
- **Re-sync after `changeset version` runs**, when ripple versions first
  become concrete. Rejected because a sync run then would write a changeset
  that re-versions the release already in flight.

## Consequences

A `lock-minor` strategy floors peer patches on catalog entries, so a
first sync normalizing `^0.11.1` down to `^0.11.1`'s floor `^0.11.0` is
the correct output of the rewrite, not drift to repair back. The chain
this ordering protects does not actually end at the registry: it ends in
a consumer's resolved tree, and that last link belongs to the consumer.
A consumer's `configDependencies` pin on `@effected/pnpm-plugin-effected`
can stay stale long after a correct release publishes, so "the packages
published" and "the published plugin's catalog names them" can both be
true while "the consumer's tree resolves them" is still false — the
terminal check is always the resolved tree
(`node_modules/@effected/<pkg>/package.json`'s `version` after install),
never the registry or the catalog alone.

[^owner-releases]: The repository owner's account of the bot's release flow,
    2026-12-27.
[^ci-version]: `package.json` — `ci:version` runs `savvy changeset version`.
[^catalog-sync-script]: `npm:rolldown-pnpm-config@3.1.0` — its `sync` command, which the
    release runs; see [the catalog-sync CLI](../interfaces/catalog-sync-cli.md)
    for its full command surface.
