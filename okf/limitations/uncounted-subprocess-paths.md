---
type: Limitation
title: Some subprocess paths record no spawn metric
description: "The spawn.count and spawn.duration metrics count only the spawns the kit starts and waits on through its observed spawn and exit; Run.detach, Run.detachSettled, github-actions' DetachedProcess and PackageManagerInstaller and oauth's Browser.open record nothing."
status: draft
x-okfit-bounds: ../modules/commands.md
tags:
  - observability
sources:
  - id: commands-metrics
    resource: ../../packages/commands/src/internal/metrics.ts
  - id: commands-run
    resource: ../../packages/commands/src/Run.ts
  - id: gha-detached
    resource: ../../packages/github-actions/src/DetachedProcess.ts
  - id: gha-installer
    resource: ../../packages/github-actions/src/PackageManagerInstaller.ts
  - id: oauth-browser
    resource: ../../packages/oauth/src/node/Browser.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T18:17:46Z
x-okfit-integrity:
  generated:
    body: 051e74be4613f339
---

# Some subprocess paths record no spawn metric

## Condition

`commands`, `git` and `github-actions` count child processes in
`effected.<segment>.spawn.count` (tagged `exit_class`) and
`effected.<segment>.spawn.duration` through two helpers of
`@effected/telemetry`: `SpawnMetrics.observeSpawn`, which wraps the spawn and counts a typed failure to
start as `spawn_failed`, and one that wraps the wait for the
process's end and counts `zero`, `nonzero`, `signal` or
`cancelled`. That one is `SpawnMetrics.observeExit` in `git` and
`github-actions`, which wait on the handle's exit code, and
`SpawnMetrics.observeExitStatus` in `commands`, which waits on its exit
status, so a signal exit is read from the status itself. The sites are `commands`' collecting `Run` members and `Run.stream`, `git`'s
runner (its availability probe included), and `github-actions`'
`ActionLogger.command` and `spawnOnce`. A process started any other way is
not counted, whether it runs or fails to start:[^commands-metrics]

- `Run.detach` in `commands`, which unrefs the child and returns its pid, and
  `Run.detachSettled`, which waits for an early exit first and may leave the
  child running.[^commands-run] (`Run.stream` reads its child's exit itself and
  counts it once, by that exit or by how its stop ended a child the
  consumer abandoned.)
- In `github-actions`, `DetachedProcess`, which spawns through core's Node
  spawner and never waits, and `PackageManagerInstaller`'s
  `npm --version` probe, which uses the spawner's `string`
  helper.[^gha-detached][^gha-installer]
- In `oauth`, `Browser.open`, which spawns the platform's browser helper
  through core's spawner and may leave it running.[^oauth-browser]

Three things about the counted paths are narrower than the names suggest:

- `spawn_failed` records no duration. `spawn.duration` carries no
  `exit_class` tag and times a process from spawn to its end, so its count
  is the processes that ended and `spawn.count`'s total exceeds it by the
  `spawn_failed` series. A spawn that is interrupted, or dies as a defect,
  before it yields a handle is not counted at all.
- An output failure has no class of its own. `commands`' `Run` and `git`'s
  runner wait for the exit beside collecting the output, so a failure there
  (in `commands`, an output-size failure from `maxOutputBytes`; `git` sets
  no size limit, so only a failed stream read) interrupts a wait already
  under way and is counted `cancelled`, the bucket a caller's timeout or
  interrupt lands in. (A run that times out keeps waiting while it stops the
  child, so a child that exits during the stop is counted by how it ended,
  `signal` or `nonzero`, and `cancelled` only when the wait is cut off first.)
  `github-actions`' `spawnOnce` drains the output before
  it waits, so a failed read there counts nothing.
- In `git` and `github-actions`, `SpawnMetrics.observeExit` assumes a handle's
  `exitStatus` settles with its `exitCode`, so reading the status after a
  failed exit code never waits.

## Symptom

A dashboard built on `spawn.count` under-reports: a detached
process leaves no series whether it ran or never started, and an
output-size failure in `commands` is indistinguishable from a cancel by the
metric alone (the span's error, a `CommandOutputError` of kind `tooLarge`,
tells them apart).

## Why it is acceptable, and the fix

The counted paths are the ones the kit both starts and waits on, which is
what `exit_class` describes. Counting the rest would take a wrapper on each
path: a spawn through the observed seam for the `npm --version` probe. `Run.detach` could
count a failed start through `SpawnMetrics.observeSpawn`, but a detached child has no
exit to count, so its failures would have no successes beside them; it is
left uncounted rather than half counted. `Run.detachSettled` sees some
exits, but a child still running when its window passes has none, and
`cancelled` would misname it. A class for an output-size failure
would be a value only `commands` can emit, which is an owner call on the
tag's closed value set.

[^commands-metrics]: `packages/commands/src/internal/metrics.ts` —
    `SpawnMetrics.observeSpawn`, `SpawnMetrics.observeExitStatus` and their classes.
[^commands-run]: `packages/commands/src/Run.ts` — `detach`, `detachSettled`.
[^gha-detached]: `packages/github-actions/src/DetachedProcess.ts`
[^gha-installer]: `packages/github-actions/src/PackageManagerInstaller.ts`
[^oauth-browser]: `packages/oauth/src/node/Browser.ts`
