---
"@effected/commands": minor
---

## Breaking Changes

### `RunOptions.timeout` runs from the spawn and waits for the child to exit

The ceiling now runs from the moment the child is spawned, on the Effect `Clock`, so a `TestClock` drives it. When it expires the run sends the command's kill signal (`SIGTERM` by default), keeps draining the child's output, waits for the child to exit, and only then fails with `CommandFailedError` of kind `"timeout"`. Before, the run failed as soon as the ceiling passed and closed the child's scope behind it.

A timeout error carries none of the child's output, so neither the error nor its message repeats what the child wrote.

**Migration:** a run no longer fails at the ceiling while the child lives on. A child that ignores `SIGTERM` now holds the run open until it exits. Set `RunOptions.killGrace`, or a `forceKillAfter` on the command, to bound the wait with `SIGKILL`.

### `ScriptedSpawner` kills a hanging process

`kill` on a `hang: true` process now ends it as `Signaled` with the signal sent, unless the process lists that signal in `trap`; `isRunning` is true until a kill ends it. Before, `kill` did nothing and `isRunning` was always false. A test that relied on a hanging process outliving a kill must trap the signal.

## Features

* `RunOptions.killGrace` bounds how long a stopped child has to exit after its first signal before its process group is sent `SIGKILL`. It has no default. It applies when the timeout expires and when captured output passes `maxOutputBytes`, and it runs on the Effect `Clock`.
* `CommandFailedError` gains an optional `signal`, the signal that ended a timed-out child, and an optional `escalated`, whether `SIGKILL` was needed. The error message says when the child was killed after the grace.
* `ScriptedSpawner` gains `ScriptResult.trap`, a list of signals a hanging process ignores, the shape of a child that ignores `SIGTERM`, and `SpawnRecord.kills`, the signals the handle's `kill` was called with in call order.
* The timeout path emits a debug span, `effected.commands.deadline.stopChild`, carrying the stop reason and whether it escalated.
