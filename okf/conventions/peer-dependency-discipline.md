---
type: Convention
title: Peer-dependency discipline
description: A kit package is a peer only when an instance of a class or a service from it crosses the package boundary at runtime; libraries keep effect as a peer; internal @effected edges float on workspace:^ so consumer trees dedupe onto one copy.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - compat
  - release
sources:
  - id: pnpm-workspace
    resource: ../../pnpm-workspace.yaml
  - id: peer-closure-test
    resource: ../../packages/workspaces/__test__/integration/peerClosure.int.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T22:54:32Z
x-okfit-integrity:
  generated:
    body: 24c5bbc2b03e948d
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:47Z
    content: f45eeb4ee69089dd
verified:
  - by: human:spencer
    at: 2026-12-31T23:03:47Z
---

# Peer-dependency discipline

## The peer test for a kit package

An edge from one `@effected/*` package to another stays a peer only when an
instance of a class or a service from the dependency crosses the package
boundary at runtime: it is passed in, returned, checked with `instanceof`, or
provided as a layer the consumer also provides. Types alone do not make a peer.
Every other kit edge is a regular dependency, with one exception: a package
that only subpath-only modules reach is an optional peer, so that a consumer of
the rest installs nothing for it. The format engines of
[`config-file`](../modules/config-file.md) and
[`markdown`](../modules/markdown.md) are such peers.

The reason is what a second copy does. Two copies of a class or a service tag
are two identities, so a value from one is not recognised by the other. Where
no instance crosses, a second copy costs only size, and a peer would make the
consumer install and declare a package it never imports.

Apply the test edge by edge, when the declaring package is converted.
A package whose `package.json` has no `"./*"` export is not converted and
still follows the closure rule: it lists every required peer of each
`@effected` package it peers on or depends on, recursively. An optional peer's
closure stays optional, and an optional declaration never closes a required
chain. `packages/workspaces/__test__/integration/peerClosure.int.test.ts`
enforces the closure rule for every published package, converted or not, and
keeps running until each package's edges have been re-declared.[^peer-closure-test]
Until then, a re-declared edge must also pass it.

## `effect` and the `@effect/*` packages

A declared `@effect/*` dependency whose own non-optional peers are left
undeclared is a defect. Unfulfilled transitive peers escape to the consumer's
importer, where pnpm's `autoInstallPeers` can bind an incompatible `effect`
version. Because `autoInstallPeers` binds an `effect` peer it cannot satisfy
anyway, an unsatisfiable one, exact or caret, glues in with no install-time
error and surfaces later as a runtime failure far from its cause. See [an
unsatisfiable effect peer installs clean and fails somewhere
else](../gotchas/exact-effect-peer-silently-satisfiable.md).

- Libraries keep `effect` as a peer dependency, never a regular one.
- Tools and applications consuming libraries declare the full stack as
  regular dependencies instead of peers, since nothing downstream needs
  to share their copy.

`pnpm peers check` has one known-issue slot and its occupant rotates,
always somewhere in the toolchain graph rather than in this workspace,
clearing when the offending tool republishes against the current
`effect` release — see [the expected `pnpm peers check`
occupant](../gotchas/expected-peers-check-occupant.md) for who currently
holds it. Do not silence the occupant, and do not
read its presence as license to tolerate a second one: any other warning
from `pnpm peers check` is a genuine closure defect to fix upstream.

## Verified workspace configuration

The workspace-level settings that keep the whole tree — this workspace
and the build toolchain alike — on a single `effect` copy live in
`pnpm-workspace.yaml` and the root `package.json`; read those directly
for exact values rather than trusting a paraphrase, since they change
with each catalog advance.

- Every published tool in the dependency chain declares its complete
  `@effect/*` peer closure as regular dependencies, so no transitive peer
  escapes to a consumer's importer where `autoInstallPeers` could bind an
  incompatible `effect`. A tool that does not is a defect to fix
  upstream, not to work around in this repo.
- `pnpm-workspace.yaml` sets `autoInstallPeers: true`,[^pnpm-workspace]
  so the tool peers of the root devDependencies are auto-installed rather
  than declared explicitly. It pins neither `dedupeDirectDeps` nor
  `dedupePeerDependents` — pnpm's defaults apply — and there is no
  `.npmrc`.
- Every package typechecks with `tsc --noEmit` against
  `typescript: catalog:effected`; `@effect/tsgo` is not a package
  dependency.
- The root `package.json` carries the toolchain devDependencies: silk, the
  vitest-agent plugin, `tsx`, `esbuild` and `@effected/plugin`. `esbuild` is the
  second bundler the bundle budgets measure. Its range comes from
  `effected:local`, a catalog the plugin's `local` block declares: `export`
  writes it to this repository's `pnpm-workspace.yaml` and it is not part of the
  built plugin, because no package uses `esbuild`. `@effected/plugin` carries
  the `effected` bin every package builds through, and it must never be a
  package's dependency, or the publishable manifest ships a build tool at
  runtime.

The pnpm resolver bug that once forced workarounds here — a v4 `effect`
peer binding into v3-wanting importers — is fixed upstream in
pnpm >= 11.12.0.

## Cross-@effected dependencies

Every internal `@effected/*` edge — peer and regular dependency alike —
uses `workspace:^`. Three enumerated exceptions stay `workspace:*`:

- the paired `devDependency` that satisfies an auto-installed peer, which
  is never published;
- the **`effected` tool's pin chain**. `@effected/plugin` depends on
  `@effected/cli`, `@effected/mcp` and `@effected/schemastore`; `cli` and
  `mcp` on `@effected/engine`; `engine` on `@effected/schemastore`; and
  `schemastore` on `@effected/semver`. These are regular dependencies, not
  peers, because the tool owns the versions it ships: the engine runs the
  pipeline of the exact `@effected/schemastore` it was built against, and a
  consumer's `schemastore.config.ts` constructs `SchemaTarget`s and
  `HostedSchema`s that the pipeline recognises by brand and checks by
  version stamp. A patch floating in anywhere below the carrier would
  change what the tool writes with no carrier version to show for it, and
  a bump of `schemastore` instead ripples down the chain, which is the
  point. It is a property of a tool whose output is the product
  ([why the commands live in the tool](../decisions/schema-commands-live-in-the-tool.md)).
- **every other `@effected/*` dependency of the tool's packages**
  (`@effected/plugin`, `cli`, `mcp`, `engine` and `bundler`). The pin
  chain's reasoning holds for the whole closure: a kit patch floating in
  under a tool version changes what the tool does with no tool release to
  show for it, and on a consumer's fresh install it can split the graph
  (effected#1333). The tool shares no values with its host beyond the
  schemastore surface, which the version stamp guards, so the dedupe
  argument for floating does not apply. A library edge never earns it.
  `entry.test.ts` in `@effected/plugin` holds the chain and all five
  manifests exact.

On `@effected/plugin` the `workspace:*` pins are **build-time inputs, not
install-time ranges**. The carrier's published `dist` inlines its whole
closure, every kit package, `effect`, `@effect/*` and the pure JS beneath
them, and its emitted manifest drops what it inlined, so a consumer's
install resolves none of it: no library's own caret, no catalog round and
no derived `effect` override reaches the tool. That is the full seal. What
the carrier still declares is what stays an import: the build toolchain,
`jiti`, Ink and React as dependencies, and `typescript`, `@types/node` and
the optional `effect`, `satori` and `@resvg/resvg-js` as peers. The
optional `effect` peer is the one place the tool meets the host's `effect`,
and only for types: the root's declarations import it, so a config's
schemas type-check against the consumer's own copy, while the code that
runs is the carrier's. On `cli`, `mcp` and `engine`, which still publish
for a front end installed alone, the pins publish as exact versions, and
there a library's own kit dependencies still float within their carets.

Floating is the point everywhere else, but it is not a way to skip a
re-release: every kit dependent re-releases with its dependency, regular
edges included, so each published caret floors on the dependency's latest
version and two kit packages released together never disagree inside one
caret line (see [every kit dependent re-releases with its dependency](../decisions/dependent-re-release.md)).
An unreleased dependent keeping an old floor beside a sibling's new one is
what split a consumer's graph in release 0.29.8. What the caret still buys
is room: a consumer's paths dedupe onto one copy at or above every floor.
Whether an edge is a peer or a regular dependency
is decided per edge by [the peer test](#the-peer-test-for-a-kit-package). That
choice is about the shared-instance contract, not the version range. Floating the regular
edges too, not only the peers, lets a consumer's paths dedupe onto one
sibling copy, which matters where a package with external dependencies surfaces a
sibling's types across its own public API.

`^` and `~` resolve identically for every package in this kit today. At
`0.x.y` with a non-zero minor — which is every package here — the
caret's "don't change the left-most non-zero digit" rule and the tilde's
"patches only" rule both mean `>=x.y.z <x.(y+1).0`, so the operator
choice changes no resolution today, and it cannot be what fixes a
peer-resolution problem — a diagnosis that credits the operator is
looking at the wrong cause. (The one `0.x` shape where they differ is
`0.0.z`, where `~` is the looser of the two; nothing in this kit sits at
`0.0.z`.)

The decision it actually makes is the `1.0.0` one. At `1.x`, `^1.2.3`
admits every later `1.x` and `~1.2.3` admits only patches. `^` is correct
there for a reason specific to this kit rather than general taste: the
goal above is that a consumer's paths dedupe onto one sibling copy, and
range width is what makes that possible. Two consumers requiring
`^1.2.0` and `^1.5.0` both resolve to a single `1.5.x`; under `~1.2.0`
and `~1.5.0` they cannot, and the tree ends up with two copies of one
package. In this kit, two resolved copies are two distinct
`Context.Service` tags, which surfaces as a service reading unprovided in
a graph that visibly provides it — not as a version error. The wider
range is the safer one here, which inverts the usual intuition toward
tighter ranges being safer.

The dependency graph among `@effected/*` packages must stay **acyclic**.
CI publishes whatever set of pending changesets it finds in one run, so
there is no strict dependency-ordered publish step for a cycle to break —
a cycle is not caught by a failing release, it simply becomes permanent.
The kit can carry as many small packages as the seams justify; what it
cannot carry is a back-edge. `lib/configs/layers.json` states the layers and
`LayerPolicy` checks each edge against them. An edge that wants to run the
other way is a sign the shared thing belongs in a third package.

The consumer-side half of why internal edges float on `workspace:^` — the
requirement that the same one-copy property this kit maintains for
itself also holds in a consumer's own tree — is covered in
[one resolved effect copy](one-resolved-effect-copy.md).

[^pnpm-workspace]: `pnpm-workspace.yaml:6` — `autoInstallPeers: true`.
[^peer-closure-test]: `packages/workspaces/__test__/integration/peerClosure.int.test.ts`:
    `closureGaps`, and the check over the published manifests.
