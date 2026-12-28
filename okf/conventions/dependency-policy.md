---
type: Convention
title: "Dependency policy: R1-R4"
description: The four rules governing what a library may depend on, and what that dependency costs the packages above it.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - bundle
sources:
  - id: schemastore-build
    resource: ../../packages/schemastore/package.json
  - id: config-file-package-json
    resource: ../../packages/config-file/package.json
  - id: lockfiles-src
    resource: ../../packages/lockfiles/src
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T19:50:38Z
x-okfit-integrity:
  generated:
    body: 4988d5fd5824edfa
---

# Dependency policy: R1-R4

Four rules govern what a library may depend on. The framing default is to
stay as Effect-native as possible: a program built only from Effect
primitives composes and typechecks as one thing.

Three gates check what a package reaches at run time and which direction its
edges point. Two are root tests. The layering check is an integration test of
`@effected/workspaces`, so the root project does not run it. None of them
checks R1. See
[tiers retired for three gates](../decisions/tiers-retired-for-three-gates.md).

## R1: external runtime dependencies are a recorded decision

> A library peer-depends on `effect` and may take `@effected/*` edges
> (`workspace:^`, whether the edge is a peer or a regular dependency),
> nothing else. An external runtime dependency is a decision recorded in
> that package's design doc, never a default. An `@effect/*` package is
> external too.

`@effected/schemastore` once took `ajv` directly for build-time schema
validation[^schemastore-build] (2026-08-04). What made that admissible:
nothing in the kit depended on `schemastore`, so R2 put `ajv` in no other
package's install, and `ajv` was build-time tooling a consumer installs as
a devDependency. The second fact stopped holding once applications
imported the library at runtime for `HostedSchema`, and on 2026-09-15 the
engine moved out to the command's package
([the engine lives in the effected tool](../decisions/schemastore-engine-lives-in-the-cli.md)).
A new external dependency should be checked against those same two facts
before being accepted, and re-checked when a consumer's use changes.

R1 does not follow from IO. A package that does no IO can still carry an
external dependency. `@effected/toml` and `@effected/glob` vendor their
engines into `src/internal/` because of R1, not because they happen to lack
IO. The vendoring keeps them free of external dependencies, hardened per the
[input-hardening standards](input-hardening-standards.md). The rule only
bites where the third-party code is large, encumbered or itself
dependency-laden. In that case the package records the dependency.

## R2: an external dependency propagates

> Depending on an `@effected` package that has an external runtime
> dependency gives you that dependency, whatever your own imports say,
> because it lands in your consumer's tree transitively.

A package's own `package.json` is therefore not enough to tell what it
costs. The `@effected/*` dependency graph has to be walked.

## R3: a platform requirement does not propagate

> A package's IO through core services is discharged by the app's platform
> layer, provided once at the edge, so its consumer pays no external
> install for it.

`@effected/config-file` depends on `@effected/walker`, which does IO, and
takes on no external runtime dependency by that edge.[^config-file-package-json]

## R4: a package is judged by its own surface, never its consumers'

> A package's IO and dependencies are judged from what it imports and does
> (plus R2), never from who consumes it.

A package that wraps `parse`/`stringify` and never touches `FileSystem`
does no IO even when its only consumer does. `@effected/lockfiles` is the
example: every entrypoint takes `content: string`, and the file reading
lives in `@effected/workspaces` instead.[^lockfiles-src] Conversely, a
package that touches `FileSystem` itself does IO, however thin the wrapper.

## What the gates hold

The related facts that a test holds are these. A library's main entry
reaches no Node-only or Bun-only module
(`__test__/main-entry-runtime.test.ts`). Its index reaches no optional peer
and no heavy dependency (`__test__/index-reach.test.ts`). An optional peer
counts when the package marks it optional, or when the sibling whose file
imports it does. The sibling's case is excused only when a package on the import
chain before the importing one, the checked package included, declares the
dependency in `dependencies` or as a peer that is not optional. Each edge sits in
its layer (`lib/configs/layers.json`, checked by `LayerPolicy`). The first
two carry a list of known violations. A package split is still the answer
when one half of a package needs an external dependency and the other half's
consumers never asked for it.

[^schemastore-build]: `packages/schemastore/package.json` — the manifest of the package that once took `ajv` and then gave it up.
[^config-file-package-json]: `packages/config-file/package.json` —
    declares no runtime dependency outside `effect` and `@effected/*`
    peers.
[^lockfiles-src]: `packages/lockfiles/src/` — every parse entrypoint
    takes `content: string` rather than a path, keeping the package free of IO.
