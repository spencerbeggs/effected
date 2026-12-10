---
type: Gotcha
title: A remove fault never reaches memfs's scoped temp directory release
description: In memfs the release of makeTempDirectoryScoped removes the directory on the volume directly, so a fault on remove never fires there; a test of a failed scoped cleanup must fault makeTempDirectoryScoped itself.
status: draft
resource: ../../packages/memfs/src/internal/volume.ts
stale_after: "2027-03-10T00:00:00Z"
tags:
  - testing
sources:
  - id: memfs-volume
    resource: ../../packages/memfs/src/internal/volume.ts
  - id: child-spawn-test
    resource: ../../packages/github-actions/__test__/ChildSpawn.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T07:51:25Z
x-okfit-integrity:
  generated:
    body: 9553f826eb4a6c80
---

# A remove fault never reaches memfs's scoped temp directory release

## What a reader sees

A test gives a `MemoryFileSystem` a fault on `remove` (`faults: { remove: ... }`) to prove that code under test survives a directory that cannot be removed when a scope closes. The code makes its directory with `makeTempDirectoryScoped`, the scope closes, and the fault never fires: the exit is a success and no removal failure is observed.

## What they would wrongly conclude

That the code already tolerates a failed removal, or that the fault's path predicate is wrong. Core's own `makeTempDirectoryScoped` releases through the filesystem's `remove`, so a `remove` fault looks like the right lever.

## What is actually true

memfs's `makeTempDirectoryScoped` is an `acquireRelease` whose release calls the volume's own removal directly (`orDie` over it), beneath the fault layer. A fault on `remove` therefore never reaches that release, though it does reach a `remove` the code under test calls itself.[^memfs-volume]

## The check

To test a failed scoped cleanup, fault `makeTempDirectoryScoped` itself with a release written as core's is: `Effect.acquireRelease(base.makeTempDirectory(options), () => Effect.orDie(fault))`, where `fault` is the failing or dying removal. Keep a `remove` fault as well for code that calls `remove` directly. `ChildSpawn.isolateRunnerFiles` is tested this way.[^child-spawn-test]

[^memfs-volume]: `packages/memfs/src/internal/volume.ts` — `makeTempDirectoryScoped` releases through `remove(volume)`, not the faulted service.

[^child-spawn-test]: `packages/github-actions/__test__/ChildSpawn.test.ts` — `failingRemoval` faults `makeTempDirectoryScoped` for this reason.
