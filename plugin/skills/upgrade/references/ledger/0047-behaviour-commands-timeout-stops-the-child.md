---
id: "0047"
title: "commands: a Run timeout runs from the spawn on the Clock, waits for the child, and kills it after a five-second grace; a child a signal ended fails kind signaled, through Run and RunOnce.commandSync alike; ScriptedSpawner kills a hanging process"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.27.0"
detect: ["Run\\.[a-zA-Z]+\\(.*timeout", "hang: true", "kind === [\"'`]timeout[\"'`]", "kind (===|!==) [\"'`](nonZero|spawn)[\"'`]", "case [\"'`](nonZero|spawn)[\"'`]:", "commandSync\\(", "SyncRun[^A-Za-z]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-children-stop-on-time"]
closes: [1655]
---

`RunOptions.timeout` in `@effected/commands` now stops the child before it fails, `ScriptedSpawner` models the stop, and `CommandFailedError` has a new kind for a child a signal ended. Only an exhaustive switch over `kind` fails to compile.

- **The ceiling runs from the spawn, on the Effect `Clock`.** A `TestClock` now drives it: `TestClock.adjust` past the timeout is what fires it. When it expires the run sends the command's kill signal (`SIGTERM` unless the command sets `killSignal`), keeps draining the child's output, waits for the child to exit, and only then fails `CommandFailedError` of kind `"timeout"`. It used to fail at the ceiling and close the child's scope behind it.
- **A child that ignores the signal is sent `SIGKILL` after a grace.** `RunOptions.killGrace` sets it; under a `timeout` it defaults to `DEFAULT_KILL_GRACE`, five seconds, unless the command sets its own `forceKillAfter`, which then bounds the wait instead. Pass `killGrace: Duration.infinity` to wait without limit. The same grace applies when captured output passes `maxOutputBytes`. So a timed-out run can now take up to the timeout plus the grace to fail.
- **The timeout error gains `signal` and `escalated`, and loses the output.** `signal` is the signal that ended the child; `escalated` says whether `SIGKILL` was needed, and is present whenever the run held a grace. The message says when the child was killed after the grace. A timeout error carries none of the child's output, in its fields or its message.
- **A recorded spawn's options gain `forceKillAfter`.** `Run` copies its grace onto a command that sets no `forceKillAfter`, so `ScriptedSpawner`'s `options` record holds it under a timeout. A test that deep-equals those options must add it.
- **A child a signal ended fails kind `"signaled"`.** A child that a signal the run did not send ends (its own `kill -KILL $$`, the OOM killer, another process) fails every `Run` member that reports failures with `CommandFailedError` of kind `"signaled"`: `signal` is set, both captured streams are carried (redacted), and `CommandFailedError.signaled` builds one. `Run.succeeds` answers `false` for it, as before. Before, it failed with kind `"spawn"`, the kind a missing binary or a bad `cwd` still gets. A child the run's own `timeout` stops stays kind `"timeout"`. `Run.stream` and `Run.detach` never read the exit, so they never report one.
- **`RunOnce.commandSync` reports a signal exit as kind `"signaled"` too.** `SyncRunResult` gains an optional `signal`, which `nodeRunSync` fills from `spawnSync`'s result, and a command a signal ended fails with `signal` set and the captured streams carried, redacted. It used to fail kind `"nonZero"` with no `exitCode`. A runner that reports an `error` beside the signal, as `spawnSync` does for its own `timeout` kill, still fails kind `"spawn"`.
- **`Retry.isTransient` judges a signal exit by what the process wrote.** A `"signaled"` error is matched against the transient patterns in its output, as a `"nonZero"` one is. A signal exit used to count as a retryable `"spawn"` failure, so a `Retry.transient()` loop over a killed child retried it every time and now retries it only when its output looks transient.
- **`ScriptedSpawner` kills a hanging process.** `kill` on a `hang: true` process now ends it as `Signaled` with the signal sent, unless its `trap` lists that signal (`SIGKILL` cannot be trapped); `isRunning` is `true` until then. Each call's signal is recorded in the spawn record's `kills`. Before, `kill` did nothing and `isRunning` was always `false`.

Check each match:

- **A run with a `timeout`**: drop any deadline or kill you wrapped around it to stop a child that outlived the ceiling, and check that the extra grace fits the caller's own budget. Set `killGrace` where five seconds is wrong.
- **A test over `hang: true`**: a test that needed the process to outlive a kill must add `trap: ["SIGTERM"]`. An untrapped hanging process still fails at the timeout, since the kill ends it at once; one that traps `SIGTERM` fails only after the grace, so advance the `TestClock` past both. Assert `escalated`, `signal` or the record's `kills` rather than timing.
- **A `switch` or comparison on a `CommandFailedError`'s `kind`**: an exhaustive `switch` (a `default` ending `error.kind satisfies never`, or `error satisfies never` once the error is one of a `Run` member's narrowed types, or a return type that needs every case) stops compiling until it handles `"signaled"`. A handler that treated `"spawn"` as "the child was ended by a signal" no longer sees those exits and must read them from `"signaled"`; a handler that treated `"spawn"` as "could not run" now has the right meaning. Hits on a `kind` of another error class (`GitHubUserAuth`, a transport failure) are not this.
- **A `RunOnce.commandSync` caller, or a hand-written `SyncRun`**: a handler that read a `"nonZero"` with no `exitCode` as a signal exit reads `"signaled"` and `signal` instead. A `SyncRun` of your own sets `signal` on its result when a signal ended the process, or the run stays `"nonZero"` with no `exitCode`.
- **A retry that leaned on a signal exit being retried**: spread `Retry.transient()` and replace its `while` with `(error) => error.kind === "signaled" || Retry.isTransient(error)`.
- **Code that read the child's output off a timeout error** reads nothing now; collect what it needs with a streaming call.

Check each shape against the installed `.d.ts`.
