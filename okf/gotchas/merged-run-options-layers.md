---
type: Gotcha
title: Two run-options layers merged side by side silently drop one of them
description: "Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions(...)) builds both layers from the same ambient run options and provides two values for one key, so one replaces the other with nothing failing: the extra env is lost, or the isolation is and git reads the machine's global config."
status: draft
resource: ../../packages/git/src/testing/GitFixture.ts
stale_after: "2027-03-10T00:00:00Z"
tags:
  - testing
sources:
  - id: git-fixture
    resource: ../../packages/git/src/testing/GitFixture.ts
  - id: git-fixture-test
    resource: ../../packages/git/__test__/integration/GitFixtureIsolated.int.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: 04dd0c83da797960
---

# Two run-options layers merged side by side silently drop one of them

## What a reader sees

A test wants an isolated git environment plus one variable of its own, so it
writes `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions({ env }))`.
It builds, it provides, and the suite runs. Both layers look like additive
configuration, and neither fails.

## What they will wrongly conclude

That the two sets of run options now both hold: the scratch `HOME` and the
fixture's pinned environment from the first, the extra variables from the
second.

## What is actually true

`Git.layerRunOptions` merges its options over the run options in force *where
it is built*. Under `Layer.mergeAll` both layers are built from the same
ambient options, neither sees the other, and both then provide a value for one
key, so one replaces the other.[^git-fixture] Either the extra `env` is lost,
or the isolation is: git then reads the machine's global config and excludes
file, and a test passes on one machine and fails on another with nothing
pointing at the cause.

Two spellings do merge. `GitFixture.layerIsolatedWith({ env })` builds one
layer from the fixture's options and the test's own, and a key the fixture sets
itself keeps the fixture's value, so extra variables cannot undo the
isolation. Or provide one layer to the other, which merges:
`Git.layerRunOptions({ env }).pipe(Layer.provide(GitFixture.layerIsolated))`.
The suite pins the merged spelling.[^git-fixture-test] The same shape applies
to any two layers that each merge over an ambient value: they merge only when
one is provided to the other.

[^git-fixture]: `packages/git/src/testing/GitFixture.ts`
[^git-fixture-test]: `packages/git/__test__/integration/GitFixtureIsolated.int.test.ts`
