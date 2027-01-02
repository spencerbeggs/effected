---
type: Decision
title: A special entry is a measured cost, not a convenience; a module subpath needs no case
description: 'Every module of a converted package has its own subpath under "./*", which is what spares an unbundled consumer the rest of the graph; a lowercase special entry is added only when a structural test proves the main entry stays clear of what it holds.'
status: stable
tags:
  - bundle
  - dx
sources:
  - id: schema-org-package-json
    resource: ../../packages/schema-org/package.json
  - id: workspaces-package-json
    resource: ../../packages/workspaces/package.json
  - id: commands-package-json
    resource: ../../packages/commands/package.json
  - id: walker-package-json
    resource: ../../packages/walker/package.json
  - id: app-package-json
    resource: ../../packages/app/package.json
  - id: mcp-package-json
    resource: ../../packages/mcp-kit/package.json
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T00:48:45Z
x-okfit-integrity:
  generated:
    body: f07c1170082a3411
  verified:
    by: human:spencer
    at: 2027-01-02T01:23:53Z
    content: 57721c839eda7b10
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-10-25T20:04:29Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-02T17:04:46Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
  - by: human:spencer
    at: 2026-12-28T16:40:17Z
  - by: human:spencer
    at: 2027-01-01T21:06:24Z
  - by: human:spencer
    at: 2027-01-02T01:23:53Z
---

# A special entry is a measured cost, not a convenience; a module subpath needs no case

## Context

Most packages ship a single `.` entrypoint. Among those that do not:
`@effected/workspaces` adds `./node-sync`, `@effected/commands` adds
`./node`, `./testing` and `./node-bounded`, `@effected/walker` adds `./node`, `@effected/app`
adds `./testing`, and `@effected/mcp-kit` adds
`./node`.[^workspaces-package-json][^commands-package-json][^walker-package-json][^app-package-json][^mcp-package-json] `"sideEffects": false` sounds like
it already solves the tree-shaking problem a subpath would solve, and
believing that is the trap this decision exists to name.

`sideEffects: false` and a subpath entrypoint answer two different
questions:

- For a **bundled** consumer, a re-export barrel tree-shakes correctly.
  Named exports stay individually reachable, so importing one class from
  `src/index.ts` retains only that class's graph. This is the case
  `sideEffects: false` describes, and it is why entrypoints are permitted
  to re-export at all.
- For an **unbundled Node consumer** — a CLI, a test run, a server,
  anything running the published files directly — there is no
  tree-shaker. Importing one named export from `index.ts` evaluates the
  whole module graph the file re-exports, whether or not that binding
  reads from it.

## Decision

**A module subpath needs no justification.** A converted package declares
`"./*"`, so each module has a subpath, and an unbundled consumer that imports
one loads that module's graph and no other. See
[the module shape](../conventions/module-shape.md). A package whose
`package.json` has no `"./*"` export is not converted, and there the rule below
applies to every subpath it adds.

**A special entry does.** This is a lowercase key such as `./testing` or
`./node`. A subpath is the only mechanism that makes a heavy, optional
part of a package cost zero for the consumers that do not use it, and a special
entry is justified by measurement rather than preference. The raw byte
figure is the one that matters, not the gzip figure, because parse cost
is what an unbundled consumer pays. Bulk alone is no longer a case for an
entry once the package's modules have subpaths: `schema-org` had `./validate`
for its 73 KB vocabulary table, and a consumer that only builds documents now
imports `@effected/schema-org/JsonLdDocument`, which does not reach
it.[^schema-org-package-json] `workspaces`' `./node-sync` and the `./node` of `commands` and walker answer a different cost: each holds the `node:` imports
(`node:fs`/`node:path`, `node:child_process`) that a sync facade's Node binding
needs and a main entry that takes its platform through `R` must never
load. `commands`' `./node-bounded` has [its own decision](commands-node-bounded-entry.md). Walker's `./node` binds `DescendSync.descendSync` / `DescendSync.descendEntriesSync` to
`node:fs` and `node:path` (`NodeSyncPort.fileSystem`, `NodeSyncPort.path`,
`NodeSyncPort.ops`). `app`'s `./testing` is the same mechanism for test
code: `AppTest.layer` reaches `@effected/memfs`, an optional peer, which a
production importer of `App` must never load; see
[app's test layer lives behind ./testing](app-testing-entrypoint.md).
`mcp-kit`'s `./node` is the same mechanism for a Node-only capability: it
carries `StdioCapture`, whose `node:async_hooks` and `node:stream` imports
the package's root must never load; see
[`@effected/mcp-kit` ships `StdioCapture` behind `./node`](mcp-node-subpath.md).

The wiring is three parts:

1. One explicit `exports` key, for example `"./testing": "./src/testing.ts"`.
2. One entry file beside `src/index.ts`, re-exports only, carrying a
   `@packageDocumentation` block stating why the split exists. It is a source
   file of its own: with per-module declarations two keys cannot name one file.
3. Nothing else — turbo, the bundler and the api-extractor model path are
   per-package, not per-entrypoint, and
   [per-module declarations](per-module-declarations-are-the-kit-default.md)
   let the two entries share the types they both name.

In a package that is not converted, a type named by the second entrypoint's
signatures should be exported **from that entrypoint**, so a consumer of the
subpath can name it from where it imports. In a converted package an entry file
holds only `export * as X` lines
([the re-export rule](../conventions/no-barrel-re-exports.md)), so a type is
reached through the namespace of the module that declares it, and no entry
re-exports a type or a value by name.

The rest holds for every package. The kit's build does not enforce this: a type the root exports is the
same declaration through either entry, and API Extractor's `ae-forgotten-export`
for it is recorded as suppressed. A type that **no** entry exports is still an
error under CI. A package that sets `declarations = "rollup"` keeps the stricter
rule, because there each entry is a closed surface. Type-only re-exports
(`export type { … }`) are erased at runtime and cost the split nothing,
but under a rollup, where API Extractor needs the class value and not just
its type — a class used as a parameter type of an exported function — the
value re-export is required and is the honest cost of the split. Record which
one it is and why, at the re-export site.

The corollary is a test obligation: review cannot enforce a reachability
boundary. Two root gates hold main entries clear of Node-only modules
(`__test__/main-entry-runtime.test.ts`) and of optional peers and heavy
dependencies (`__test__/index-reach.test.ts`), except the packages each gate
lists as known or exempt. `workspaces` is one of the known ones. For any other
boundary, a package with a split ships a structural test asserting it, with a
positive control — assert that the light entrypoint's transitive
module graph excludes the heavy module, and that the heavy entrypoint's
graph includes it, so a test that has quietly stopped resolving anything
fails instead of passing vacuously. Walker, app and mcp each carry theirs in
`__test__/entrypoints.test.ts`: walker's asserts that nothing reachable from
`.` is `./node` or imports a `node:` built-in, app's that nothing
reachable from `.` names `@effected/memfs`, the testing modules or a
self-reference to `@effected/app/testing`, type-only imports included, and
mcp's that nothing reachable from `.` or `./testing` reaches `node.ts` or
`StdioCapture.ts`; all three have the positive control.

A subpath that needs a built-declaration test (one that pins what the entry
exports and that the root's types are declared once, such as
`@effected/git/testing`'s `testing-declarations.test.ts`) makes its package
read its own build, so the package must be in `READS_OWN_BUILD` in
`lib/scripts/test-builds.ts`. A package missing from it still passes locally
on an old `dist/prod` and fails on a runner's clean checkout. The root
`__test__/reads-own-build.test.ts` fails when a package test anchors a
`dist/prod` path on its own location and its package is not listed.

See [the case-collision rule](../gotchas/subpath-case-collision.md) for
the naming trap a subpath walks into on a case-insensitive filesystem.

## Alternatives rejected

- **Ship everything from `.` and rely on `sideEffects: false`.** Rejected
  because it only helps a bundled consumer; an unbundled Node consumer
  still pays for the whole graph on any import.
- **Add special entries defensively.** Rejected as unmeasured cost: one is
  justified only when a measured, heavy, optional part of the
  graph exists — most packages have no such part.

## Consequences

A package considering a special entry must first measure the raw byte cost of
the candidate module and write the reachability test before adding the
`exports` key, not after.

[^schema-org-package-json]: `packages/schema-org/package.json` — `exports` carries
    no lowercase entry; `__test__/entrypoints.test.ts` in that package holds the
    table behind `Conformance` and `Vocabulary`.
[^workspaces-package-json]: `packages/workspaces/package.json` — `exports` carries
    `"./node-sync": "./src/node-sync.ts"` alongside `.`.
[^commands-package-json]: `packages/commands/package.json` — `exports` carries
    `"./node"`, `"./testing"` and `"./node-bounded"` alongside `.`; its reachability
    test is `__test__/entrypoints.test.ts`.
[^walker-package-json]: `packages/walker/package.json` — `exports` carries
    `"./node": "./src/node.ts"` alongside `.`; its reachability
    test is `__test__/entrypoints.test.ts`.
[^app-package-json]: `packages/app/package.json` — `exports` carries
    `"./testing": "./src/testing.ts"` alongside `.`, and `@effected/memfs`
    is marked optional in `peerDependenciesMeta`.
[^mcp-package-json]: `packages/mcp-kit/package.json` — `exports` carries
    `"./node": "./src/node.ts"` alongside `.`; its reachability test is
    `__test__/entrypoints.test.ts`.
