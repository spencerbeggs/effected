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

### No span receives the child's output, and a command error's `message` no longer repeats it

Nothing a child printed now reaches what an `effected.commands.*` span receives: not its attributes and not its exit, failed or successful. A span ends with the exit of the effect it wraps, and a tracer may inspect or serialize that exit object, not only render its message, so before this a failing child's output reached an exporter through the error's `stdout` and `stderr`, and a successful run's output through its value (`Run.collect`'s `CommandOutput`, `Run.text`'s text, `Run.json`'s decoded value).

Every `Run` span (`collect`, `collectTee`, `bytes`, `text`, `lines`, `json`, `jsonLine`, `exitCode`, `succeeds`, `detach`) now ends with an empty token in place of the success value, and, when the run fails, with a stand-in error of the same `_tag`, `kind`, message, command, redacted arguments, exit code and signal that carries no captured stream and no `"notJson"` or `"schema"` `cause` (the parse or decode failure, whose text can quote the line that failed). The span still covers the child's whole run and still ends as a failure, and it ends with the stand-in even when an interruption of the caller is pending. `RunOnce.run`'s span does the same for its work's value and for a command error the work fails with, and `ToolDiscovery.resolve`'s span ends without the `ResolvedTool` and with a `ToolVersionMismatchError` whose versions read `***`, because each version is read out of what a probe printed.

`CommandFailedError.message` and `CommandOutputError.message` now name the command (its arguments redacted), the kind, and the exit code or signal, and nothing the child wrote. Before, both ended with the last 2000 characters of captured stderr (`CommandFailedError` fell back to stdout).

The caller still receives the real value and the whole error: the captured streams are on the error's `stdout` and `stderr` fields, redacted as before, and a `"notJson"` or `"schema"` failure keeps its `cause`. Once the caller holds the output, its own spans and logs are its responsibility.

**Migration:** code that matched on or displayed the output through `message` reads `error.stderr` or `error.stdout` instead, or calls `error.messageWithOutput()` for the old line in its own log. A test or custom tracer that read a `Run` span's exit value, or the captured streams on its error, reads the caller's result instead.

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
* `OutputVeil` keeps what a child printed out of a span of your own that encloses a `Run` call. Pass `OutputVeil.veil(standIn)` as the last argument of `Effect.fn` and wrap the function in `OutputVeil.unveiled`, or pipe `veil` before `Effect.withSpan` and `OutputVeil.unveil` after it: the span ends with an empty token in place of the value and with `standIn`'s output-free error in place of each failure, while the caller receives the very value and error the code produced. `OutputVeil.commandStandIn` is that stand-in for `CommandFailedError` and `CommandOutputError`, and the piece to reuse on your own error's `cause`. The veil covers the whole cause: `standIn` is applied to every failure and every defect, so a failure that reaches the span as a defect (core elects every failure beside a dying finalizer to one) is stood in for too. A defect `standIn` does not recognise, and an interruption, pass as they are; let your `standIn` fall back to `OutputVeil.commandStandIn` rather than returning the value, because a command error your `mapError` never saw can arrive on its own.
* `OutputVeil.commandStandInCause(cause)` maps a whole cause through `OutputVeil.commandStandIn`: each command error, typed failure or defect, becomes its output-free stand-in, each reason keeps its kind and annotations, and interruptions and other values pass as they are. Use it before a cause goes to a log line, a defect record or a span `OutputVeil` does not cover, since a command error can arrive as a defect that carries its captured streams.
* `OutputVeil.catchCauseAlways(f)` is `Effect.catchCause` whose handler a pending interruption cannot skip, in data-first and pipeable forms. The work stays interruptible and only the handler does not. Use it for a mapping of a cause that must run, such as `OutputVeil.commandStandInCause`: `Effect.onExit` and `Effect.onError` also run, but they cannot replace the cause.
* `CommandFailedErrorOf<K>` and `CommandOutputErrorOf<K>` name an error narrowed to the kinds in `K`, and `RunCollectError`, `RunTextError`, `RunJsonError`, `RunJsonLineError` and `RunSpawnError` name each `Run` member's failure, so a caller can type its own mapping function against exactly what it handles.

## Bug Fixes

* A run whose spawn scope also holds a finalizer that dies while it closes still fails classified. Core puts the finalizer's defect beside the run's own failure and elects that failure to a defect, which used to carry the run's internal failure out of `Run` unclassified, with a signalled child's captured output on it, into the span and to the caller. The run's failure is now classified wherever it sits in the cause and keeps the kind core gave it: the caller's cause holds the same `CommandFailedError` or `CommandOutputError` it would have failed with, as a defect, beside the finalizer's own defect. No span of the package (`Run`, `RunOnce.run`, `ToolDiscovery.resolve` and `isAvailable`) receives the output either way.
* The same run with an interruption of the caller pending as the finalizer dies no longer hands the child's output to the span or the caller. Core runs no recovery handler of an interruptible region once an interruption is pending, which skipped the run's classification and its span's stand-in and let the internal failure out with the captured streams on it. `Run` now classifies and stands in where an interruption cannot skip them, so the span ends with `Die(stand-in), Die(finalizer defect), Interrupt`, and the caller receives the same stand-ins: under that coincidence the caller gets no output, because the swap back to the real error outside the span is skipped too. The run's internal failures also hold no captured output any more, so one that left `Run` unclassified by some other path would carry nothing the child wrote. `OutputVeil.veil` maps the same way, so a span of your own wrapped with it keeps its stand-in under a pending interruption.

## Documentation

* `RunOptions.killGrace` says that it also bounds an interruption from outside the run (a caller's own `Effect.timeout`, a fiber interrupt): the run copies the grace onto the command as its `forceKillAfter` when the command sets none, with or without a `timeout`.
* `Run.collect` carries a recipe for a child whose stdout is read and bounded while stdin and stderr are ignored, so stderr never counts against `maxOutputBytes`, with an explicit `timeout` and `killGrace`.
