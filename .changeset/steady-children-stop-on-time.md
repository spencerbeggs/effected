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

### A command error's `message` no longer repeats the child's output

`CommandFailedError.message` and `CommandOutputError.message` now name the command (its arguments redacted), the kind, and the exit code or signal, and nothing the child wrote. Before, both ended with the last 2000 characters of captured stderr (`CommandFailedError` fell back to stdout). Every `Run` member is a span, and a span ends with the run's exit, so a failing child's output reached the span an exporter records before any caller could catch the error. The captured streams are still on the error's `stdout` and `stderr` fields, redacted as before.

**Migration:** code that matched on or displayed the output through `message` reads `error.stderr` or `error.stdout` instead, or calls `error.messageWithOutput()` for the old line in its own log. A failure's `cause` is unchanged: for `"notJson"` and `"schema"` it is the parse or decode failure, whose own text can quote the line that failed.

### Each `Run` member declares only the failure kinds it can raise

The error channel of each `Run` member is now a named alias that lists exactly the kinds that member can raise, where every member but `Run.succeeds` declared `CommandFailedError | CommandOutputError` (and `Run.stream` and `Run.detach` `CommandFailedError`):

| Member | Declared failure | `CommandFailedError` kinds | `CommandOutputError` kinds |
| :-- | :-- | :-- | :-- |
| `collect`, `collectTee`, `exitCode` | `RunCollectError` | `spawn`, `signaled`, `timeout` | `tooLarge` |
| `text`, `lines`, `bytes` | `RunTextError` | all four | `tooLarge` |
| `json` | `RunJsonError` | all four | all three |
| `jsonLine` | `RunJsonLineError` | `spawn`, `signaled`, `timeout` | all three |
| `stream`, `detach` | `RunSpawnError` | `spawn` | none |

The values are the same `CommandFailedError` and `CommandOutputError` instances as before: `catchTag`, `instanceof` and every field work unchanged, and no runtime behaviour moved. The static factories narrow the same way: `CommandFailedError.nonZero` returns `CommandFailedErrorOf<"nonZero">`, and likewise `spawn`, `signaled` and `timedOut`.

**Migration:** an exhaustive `switch` on `kind` drops the arms for kinds its member never raises (`"nonZero"` after `Run.collect`, `"notJson"` and `"schema"` after anything but `Run.json` and `Run.jsonLine`): they no longer compile. The aliases are unions with one member per kind, so a `switch` narrows the error itself, and its `default` arm writes `error satisfies never` (`error.kind satisfies never` no longer compiles there, because the error is already `never`). A function typed to take the whole `CommandFailedError` still accepts every narrowed value.

## Features

* `CommandFailedError.signaled` builds the `"signaled"` error from a command, the signal and the captured streams.
* `SyncRunResult` gains an optional `signal`, the signal that ended the process, which `nodeRunSync` fills from `spawnSync`'s result. A hand-written `SyncRun` sets it to have `RunOnce.commandSync` report a signal exit as `"signaled"`.

* `RunOptions.killGrace` bounds how long a stopped child has to exit after its first signal before its process group is sent `SIGKILL`. Under a `timeout` it defaults to `DEFAULT_KILL_GRACE`, five seconds, unless the command sets its own `forceKillAfter`; an explicit value always wins. It applies when the timeout expires and when captured output passes `maxOutputBytes`, and it runs on the Effect `Clock`.
* `CommandFailedError` gains an optional `signal`, the signal that ended a timed-out child, and an optional `escalated`, whether `SIGKILL` was needed, present whenever the run held a kill grace. The error message says when the child was killed after the grace.
* `ScriptedSpawner` gains `ScriptResult.trap`, a list of signals a hanging process ignores, the shape of a child that ignores `SIGTERM`, and `SpawnRecord.kills`, the signals the handle's `kill` was called with in call order.
* The timeout path emits a debug span, `effected.commands.deadline.stopChild`, carrying the stop reason and whether it escalated.
* `CommandFailedError.messageWithOutput()` and `CommandOutputError.messageWithOutput()` render the `message` followed by the last 2000 characters of captured stderr (for `CommandFailedError`, stdout when stderr holds no text), for a caller that wants the output in its own log line.
* `CommandFailedErrorOf<K>` and `CommandOutputErrorOf<K>` name an error narrowed to the kinds in `K`, and `RunCollectError`, `RunTextError`, `RunJsonError`, `RunJsonLineError` and `RunSpawnError` name each `Run` member's failure, so a caller can type its own mapping function against exactly what it handles.

## Documentation

* `RunOptions.killGrace` says that it also bounds an interruption from outside the run (a caller's own `Effect.timeout`, a fiber interrupt): the run copies the grace onto the command as its `forceKillAfter` when the command sets none, with or without a `timeout`.
* `Run.collect` carries a recipe for a child whose stdout is read and bounded while stdin and stderr are ignored, so stderr never counts against `maxOutputBytes`, with an explicit `timeout` and `killGrace`.
