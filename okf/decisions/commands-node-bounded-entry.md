---
type: Decision
title: "@effected/commands keeps ./node-bounded beside ./node, because it must load without importing Effect"
description: "The module shape folds every Node entry of a converted package into ./node; ./node-bounded is the one exception, because its guarantee is that importing it loads no Effect module, which an import of ./node cannot give."
status: draft
tags:
  - architecture
  - bundle
  - compat
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2027-01-01T00:00:00Z"
  - id: node-bounded
    resource: ../../packages/commands/src/node-bounded.ts
  - id: entrypoints-test
    resource: ../../packages/commands/__test__/entrypoints.test.ts
  - id: special-entries
    resource: ../../__test__/support/special-entries.ts
  - id: special-entries-test
    resource: ../../__test__/special-entries.test.ts
generated:
  by: okfit/claude-code
  at: 2027-01-02T00:48:45Z
x-okfit-integrity:
  generated:
    body: d06be4bcad8a2507
---

# `@effected/commands` keeps `./node-bounded` beside `./node`, because it must load without importing Effect

## Context

A converted package puts everything that needs Node behind one entry, `./node`
([the module shape](../conventions/module-shape.md#special-entries)). When
`commands` was converted, its `./node-sync` went that way. It had a second Node
entry, `./node-bounded`, which exports `runBounded`: one child process run under
a deadline, for a hook, a monitor or a launcher that is a plain Node program
([what it does](../modules/commands.md#a-bounded-child-without-effect)).

The entry makes one promise that no other entry of the kit makes: importing it
loads no Effect module. Its built file imports `node:child_process` and
`node:process` and nothing else, and its declarations import
nothing.[^node-bounded]

## Decision

`./node-bounded` stays an entry of its own, flat, with no import from
`src/node/` or from any other file of the package. Decided by the owner on
2027-01-01.[^owner-ruling]

**Why `./node` cannot hold it.** `./node` is a list of `export * as` lines, and
an import of it loads every module behind it. `ModuleResolver` is Effect code and
`NodeRunOnce` builds on `RunOnce`, which is, so a program that imported `runBounded` from there
would load Effect, and would fail where `effect` is not installed. A bundler could
drop the unused modules, but the promise is made to an unbundled program too.

**The test that proves it** is `packages/commands/__test__/entrypoints.test.ts`,
over the built package:[^entrypoints-test]

- The built entry is one module whose only imports are the two `node:` built-ins,
  and no built module of `./node` is reachable from it. The same walk finds
  `effect` behind `./node` and `.`, so it can see what it denies.
- A copy of the built package is put where `effect` cannot be resolved. The
  entry imports there and runs a child. `./node` and the `Tool` module fail to
  load there.

**The gate that keeps it the only one** is the root `special-entries` test. It
reports any `./node-*` or `./bun-*` key of a converted package unless
`KEPT_ENTRIES` names the key with a reason.[^special-entries] The map has this
one entry, a test holds it to exactly that, and an exception that no converted
package uses fails.[^special-entries-test]

## Alternatives rejected

- **Fold it into `./node`, as `./node-sync` was.** Rejected: it breaks the
  promise above for every unbundled consumer, and the test would have to go.
- **Publish it as a module, `@effected/commands/NodeBounded`.** Rejected: a
  module under `./*` belongs on the index, and the main entry may reach no
  `node:` import
  ([the index](../conventions/module-shape.md#the-index-and-the-exports-map)).
- **Let the gate pass any entry with a good reason in its package.** Rejected:
  the next `./node-something` would then need no decision.

## Consequences

`commands` is the one converted package with a lowercase Node entry beside
`./node`. Another package that wants one adds a line to `KEPT_ENTRIES`, with a
reason and a decision of its own.

`effect` stays a required peer of the package, so a consumer of this entry alone
installs `effect` and never loads it.

The exception can go when any of these holds, and the gate then asks for its line
to be removed:

- No consumer needs to run a bounded child without Effect, so the entry retires.
- The function moves to a package that has no `effect` peer.
- Every module behind `./node` loads without Effect, which today would mean
  changing `ModuleResolver` and `NodeRunOnce` at least.

[^owner-ruling]: conversation with the repository owner, 2027-01-01.
[^node-bounded]: `packages/commands/src/node-bounded.ts`: its header and its two
    imports.
[^entrypoints-test]: `packages/commands/__test__/entrypoints.test.ts`: the suite
    "./node-bounded loads without effect".
[^special-entries]: `__test__/support/special-entries.ts`: `KEPT_ENTRIES`,
    `specialEntryProblems` and `staleKeptEntries`.
[^special-entries-test]: `__test__/special-entries.test.ts`.
