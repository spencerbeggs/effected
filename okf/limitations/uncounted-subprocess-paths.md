---
type: Limitation
title: Some subprocess paths record no spawn metric
description: "The spawn.count and spawn.duration metrics count only processes the kit waits on through its observed exit; Run.stream, Run.detach, a spawn that fails to start, and github-actions' DetachedProcess and PackageManagerInstaller record nothing."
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
generated:
  by: "okfit/claude-code"
  at: 2026-12-04T23:04:43Z
x-okfit-integrity:
  generated:
    body: 43dc719ab8bba935
---

# Some subprocess paths record no spawn metric

## Condition

`commands`, `git` and `github-actions` count child processes in
`effected.<segment>.spawn.count` (tagged `exit_class`) and
`effected.<segment>.spawn.duration` through one helper, `observeExit`,
which wraps the wait for a spawned process's exit code. A process the kit
never waits on that way is not counted:[^commands-metrics]

- `Run.stream` in `commands`, which reads lines through the spawner's
  `streamLines`, and `Run.detach`, which unrefs the child and returns its
  pid.[^commands-run]
- A spawn that fails to start (a missing executable): the failure happens
  before there is a handle to observe, and `observeExit` counts only an
  exit code, a signal or an interruption.
- In `github-actions`, `DetachedProcess`, which spawns through
  `node:child_process` directly, and `PackageManagerInstaller`'s
  `npm --version` probe, which uses the spawner's `string`
  helper.[^gha-detached][^gha-installer]

`observeExit` assumes a handle's `exitStatus` settles with its
`exitCode`, so reading the status after a failed exit code never waits.
How an output failure counts differs by package: `commands`' `Run` and
`git`'s runner wait for the exit beside collecting the output, so a failure
there (in `commands`, an output-size failure from `maxOutputBytes`; `git`
sets no size limit, so only a failed stream read) interrupts the wait and is
counted `cancelled`, while `github-actions`' `spawnOnce` drains the output
before it waits and counts nothing.

## Symptom

A dashboard built on `spawn.count` under-reports: a streamed or detached
process, or a command that never started, leaves no series, and a run of
`ENOENT` failures shows as no activity rather than as failures.

## Why it is acceptable, and the fix

The counted paths are the ones that end with an observable exit, which is
what `exit_class` describes. Counting the rest would take a wrapper on each
path: an exit observer on the stream's end for `Run.stream`, no exit at all
for a detached child, and a new `exit_class` value (say `spawn_failed`)
for a process that never started, which is an owner call on the tag's
closed value set.

[^commands-metrics]: `packages/commands/src/internal/metrics.ts` —
    `observeExit` and its classes.
[^commands-run]: `packages/commands/src/Run.ts` — `stream` and `detach`.
[^gha-detached]: `packages/github-actions/src/DetachedProcess.ts`
[^gha-installer]: `packages/github-actions/src/PackageManagerInstaller.ts`
