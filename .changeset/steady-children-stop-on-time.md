---
"@effected/commands": minor
---

## Breaking Changes

### `RunOptions.timeout` runs from the spawn and waits for the child to exit

The ceiling now runs from the moment the child is spawned, on the Effect `Clock`, so a `TestClock` drives it. When it expires the run sends the command's kill signal (`SIGTERM` by default), keeps draining the child's output, waits for the child to exit, and only then fails with `CommandFailedError` of kind `"timeout"`. Before, the run failed as soon as the ceiling passed and closed the child's scope behind it.

A timeout error carries none of the child's output, so neither the error nor its message repeats what the child wrote.

**Migration:** a run no longer fails at the ceiling while the child lives on. A child that ignores `SIGTERM` is sent `SIGKILL` after `RunOptions.killGrace`, five seconds unless set; a command's own `forceKillAfter` bounds the wait instead when no `killGrace` is set. Pass `killGrace: Duration.infinity` to wait for the child without limit.

### `ScriptedSpawner` kills a hanging process

`kill` on a `hang: true` process now ends it as `Signaled` with the signal sent, unless the process lists that signal in `trap`; `isRunning` is true until a kill ends it. Before, `kill` did nothing and `isRunning` was always false. A test that relied on a hanging process outliving a kill must trap the signal.

### `CommandFailedError` tells a child a signal ended from one that never started

A child that a signal the run did not send ends (its own `kill -KILL $$`, the OOM killer, another process) now fails every `Run` member that reports failures with `CommandFailedError` of kind `"signaled"`, its `signal` set and both captured streams carried, redacted. `Run.succeeds` answers `false` for it, as before. Before, it failed with kind `"spawn"`, the same kind a missing binary or a bad `cwd` gets, with core's `PlatformError` as its `cause`. A child the run's own `timeout` stops stays kind `"timeout"`, and an output overflow stays `CommandOutputError` of kind `"tooLarge"`.

`RunOnce.commandSync` does the same: a command a signal ended fails with kind `"signaled"` and its `signal` set, where it failed with kind `"nonZero"` and no `exitCode`. A runner that reports an `error` beside the signal, as `spawnSync` does for its own timeout, still fails with kind `"spawn"`.

**Migration:** `kind` gains a member, so an exhaustive `switch` over it no longer compiles until it handles `"signaled"`. Code that treated `"spawn"` as "could not run" no longer sees signal exits there, and code that read a `RunOnce.commandSync` `"nonZero"` with no `exitCode` as a signal exit no longer sees one; read them from `"signaled"`. `Retry.isTransient` now judges a signal exit by the transient patterns over what the process wrote, as it does a non-zero exit, where a signal exit used to count as a retryable spawn failure.

## Features

* `CommandFailedError.signaled` builds the `"signaled"` error from a command, the signal and the captured streams.
* `SyncRunResult` gains an optional `signal`, the signal that ended the process, which `nodeRunSync` fills from `spawnSync`'s result. A hand-written `SyncRun` sets it to have `RunOnce.commandSync` report a signal exit as `"signaled"`.

* `RunOptions.killGrace` bounds how long a stopped child has to exit after its first signal before its process group is sent `SIGKILL`. Under a `timeout` it defaults to `DEFAULT_KILL_GRACE`, five seconds, unless the command sets its own `forceKillAfter`; an explicit value always wins. It applies when the timeout expires and when captured output passes `maxOutputBytes`, and it runs on the Effect `Clock`.
* `CommandFailedError` gains an optional `signal`, the signal that ended a timed-out child, and an optional `escalated`, whether `SIGKILL` was needed, present whenever the run held a kill grace. The error message says when the child was killed after the grace.
* `ScriptedSpawner` gains `ScriptResult.trap`, a list of signals a hanging process ignores, the shape of a child that ignores `SIGTERM`, and `SpawnRecord.kills`, the signals the handle's `kill` was called with in call order.
* The timeout path emits a debug span, `effected.commands.deadline.stopChild`, carrying the stop reason and whether it escalated.
