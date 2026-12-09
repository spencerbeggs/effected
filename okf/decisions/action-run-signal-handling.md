---
type: Decision
title: Action.run handles SIGINT and SIGTERM itself rather than through core's runMain
description: Action.run installs its own listeners, interrupts the program on the first signal so finalizers run, and leaves 130 or 143 in process.exitCode; running the program under NodeRuntime.runMain was rejected because it calls process.exit, reports a failure a second time, holds the event loop open and exits 130 for both signals.
status: draft
tags:
  - architecture
  - github
  - ci
sources:
  - id: action-ts
    resource: ../../packages/github-actions/src/Action.ts
  - id: effect-runtime
    resource: ../../.repos/effect/packages/effect/src/Runtime.ts
  - id: node-runtime
    resource: "npm:@effect/platform-node-shared/NodeRuntime"
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T06:56:46Z
x-okfit-integrity:
  generated:
    body: a94573be64fcdc93
---

# Action.run handles SIGINT and SIGTERM itself rather than through core's runMain

## Context

When a job is cancelled the runner sends the action's process `SIGINT`, then
`SIGTERM` about 7.5 seconds later, then kills the process tree about 2.5
seconds after that. Under Node's default disposition the first signal ends the
process at once: no scope closes, so a child spawned through
`ChildProcessSpawner` is orphaned and a credential cleanup held in a scope
(`Checkout`'s `"action"` lifetime) never runs.

`Action.run` already owns everything an entry point does around the program:
it holds the run layer's scope by hand, writes the one `::error::` line, sets
`process.exitCode` and never rejects (see
[actions-runtime](../interfaces/actions-runtime.md)). Core ships a runner that
handles signals, `NodeRuntime.runMain`, built on `Runtime.makeRunMain`, so the
question was whether to run the program under it or to handle the two signals
inside `Action.run`.

## Decision

`Action.run` handles the signals itself.[^action-ts]

- While the program runs it holds one listener for `SIGINT` and `SIGTERM`.
  The first signal interrupts the root fiber: the program's scopes close and
  its finalizers run, then the failure report is written and the run layer is
  released. Only the layer build and the program are interruptible; the
  report and the release run masked.
- The run sets `process.exitCode` to `128` plus the signal's number, `130` for
  `SIGINT` and `143` for `SIGTERM`, keyed on the first signal received. It
  never calls `process.exit`.
- An interruption and nothing else is one plain log line, not an `::error::`
  annotation, because the runner reports the cancellation itself. A signalled
  run that also failed for another reason keeps its `::error::` line and still
  takes the signal's code.
- A later signal neither restarts nor abandons the interruption; it logs that
  the finalizers are still running.
- Both listeners are removed when the root fiber ends, on every path.
- `interruptOnSignal: false` installs no listener and leaves both signals to
  Node's default.
- `Action.run` does not know whether it is running a `pre`, `main` or `post`
  entry, so all three behave alike.
- `Action.run` adds no keep-alive. A program that waits on nothing (an
  `Effect.never`, a `Deferred` no fiber completes) leaves Node an empty event
  loop, and an entry that awaits `Action.run` exits `13` at once.

## Alternatives rejected

**Run the program under `NodeRuntime.runMain`.** Rejected on four counts, each
read from core's source:[^effect-runtime][^node-runtime]

- **It calls `process.exit`.** Its teardown exits the process itself after a
  signal or on any non-zero code. `Action.run` never exits: it sets
  `process.exitCode` and resolves its promise, so whatever the entry script
  does after `await Action.run(...)` still runs, and a test can call it in
  process.
- **It reports the failure again.** `makeRunMain` logs an unhandled cause on
  the outermost fiber unless the caller passes `disableErrorReporting`.
  `Action.run` already renders the failure as one `::error::` line with the
  full cause behind `::debug::`; a second rendering would have to be switched
  off at every call.
- **It keeps the event loop alive.** `makeRunMain` holds a long interval for
  as long as the main fiber runs. A program that is waiting on nothing would
  then sit until the job's timeout instead of ending at once.
- **It exits `130` for `SIGTERM` too.** One listener serves both signals, and
  `Runtime.defaultTeardown` answers `130` for any interruption that carries no
  `InterruptExitCode` annotation. A workflow or a wrapper reading the exit
  code could not tell the runner's second signal from its first.

**Leave the signals to Node's default.** Rejected as the default because a
cancelled job then ends with no finalizer run; it stays available as
`interruptOnSignal: false`.

## Consequences

- A finalizer has only the runner's window between the first signal and the
  kill, so cleanup held in a scope must be short.
- A signal that arrives inside an uninterruptible region takes effect when the
  region ends, and one that arrives after the program succeeded, while the run
  layer is being released, leaves the success alone.
- A cancelled `post` entry exits `130` or `143` like any other entry; a
  `catch` and `catchDefect` net around a post program does not turn an
  interruption into a success.
- An action must not install its own `SIGINT` or `SIGTERM` handler beside
  `Action.run`'s.
- The listener behaviour is pinned in process by
  `packages/github-actions/__test__/Action.signals.test.ts`, and under real
  signals sent to a real `node` process by
  `packages/github-actions/__test__/Action.signals.int.test.ts`, which is
  skipped on Windows, where a signal cannot be delivered to a handler.

[^action-ts]: `packages/github-actions/src/Action.ts`, `Action.run` and the
    `interruptOnSignal` option's documentation.
[^effect-runtime]: `.repos/effect/packages/effect/src/Runtime.ts`,
    `makeRunMain` and `defaultTeardown`.
[^node-runtime]: `@effect/platform-node-shared`'s `NodeRuntime` module, the
    `runMain` it builds on `Runtime.makeRunMain`.
