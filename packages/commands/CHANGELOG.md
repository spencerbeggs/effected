# @effected/commands

## 0.31.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.31.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.31.0

### Breaking Changes

#### `ModuleResolution` is now `ModuleResolver`

- The class exported from `@effected/commands/node-sync` is renamed, with no alias for the old name. Its methods are unchanged. The span `effected.commands.ModuleResolution.loadOptional` is now `effected.commands.ModuleResolver.loadOptional`.

- **Migration:** rename the import and its uses, and update any dashboard or alert that selects the old span name.

```ts
import { ModuleResolver } from "@effected/commands/node-sync";
```

#### `Run.detach` ignores the streams you leave unset

- `Run.detach` now sets each of `stdin`, `stdout` and `stderr` that the command leaves unset to `"ignore"`, not a pipe. Nothing read that pipe, so a child that filled it blocked, and the program could not exit while the child held it open. In a pipeline this applies to the first command's `stdin` and the last one's `stdout` and `stderr`. A stream you set is passed on as it is.

- **Migration:** set `"pipe"` explicitly if the child waits on an open `stdin`, or if your own spawner reads the handle.

#### Failed-start errors no longer show the command's arguments

- This is a security fix. The errors that `runBounded` (`./node-bounded`), `nodeSpawnSync` and `nodeRunSync` (`./node-sync`) report for a command that cannot start no longer show its arguments: `spawnargs` is gone, and an argument quoted in the message or stack is cut.

- On `nodeSpawnSync` and `nodeRunSync` the `error` is now a copy whose class is `Error`. It keeps `name`, `code`, `errno`, `syscall`, `path` and the stack.

- `nodeSpawnSync` now reports an argument Node refuses, such as one holding a NUL byte, through `error` where it used to throw. On a failed start it answers `stdout: ""`.

- **Migration:** branch on `error.code` or `error.name`, not on `instanceof TypeError`. Stop reading `spawnargs`. If you relied on `nodeSpawnSync` throwing, check `error` instead. [#1831][#1831]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

#### `Run.detachSettled`

- `Run.detachSettled(command, { settle })` starts a process, reports a failure that comes within the `settle` window, and otherwise leaves the child running. Use it where `Run.detach` is not enough because a child that starts and fails at once must be noticed, such as a helper that opens a browser.

- It succeeds with `Option.some(pid)` for a child still running when the window passes, and `Option.none()` for one that already exited zero. It fails with a `CommandFailedError` when the process cannot start, exits non-zero or is ended by a signal. A standard stream the command leaves unset is ignored. The new types are `RunDetachSettledOptions` and `RunDetachSettledError`, and the span is `effected.commands.Run.detachSettled`.

```ts
import { Run } from "@effected/commands";
import { Effect, Redacted } from "effect";
import { ChildProcess } from "effect/process";

const open = (url: string) =>
  Run.detachSettled(ChildProcess.make("xdg-open", [Redacted.make(url)]), { settle: "3 seconds" }).pipe(
    Effect.catchTag("CommandFailedError", (error) => Effect.logWarning(`no browser was opened (${error.kind})`)),
  );
```

### Bug Fixes

- A failed start's `cause`, on every `Run` member and on `RunOnce.commandSync`, now shows no more of the command than `command` and `args`: `redact` matches, `Redacted` arguments and the values of secret-looking flags are scrubbed from it
- The `cause` is now a rebuilt copy. Node's `spawnargs` and other extra fields are gone, and the inner error is a plain `Error` that keeps `name`, `message`, `stack`, `code`, `errno`, `syscall` and `path`
- `redact` now also scrubs the error's `command`, for every kind of failure [#1829][#1829]
- `Run.stream` given a `maxLineBytes` of `NaN` no longer runs with no line bound: the stream now dies with a `RangeError` defect. Pass a number, or `Infinity` to leave lines unbounded on purpose

### Documentation

- `Run.detach` now states that its error holds the command's arguments, and that the span ends with them. Pass a sensitive argument as a `Redacted` [#1819][#1819]
- The documentation for a detached pipeline's error now states that it names the pipeline's programs and none of their arguments [#1833][#1833]

### Refactoring

- `Run.stream` splits lines with `LineSplitter` from `@effected/source` [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | added | — | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

[#1841][#1841]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.30.1

### Bug Fixes

- `ModuleImport.versioned` and `ModuleResolution.loadOptional` fail with their own typed error when reading `code` from the thrown value itself throws, where they died with that second error [#1810][#1810]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.30.0

### Features

#### `ExecutableLookup.find`

- Finds which file `PATH` names for an executable without running anything, leaving out files inside directories you exclude. It lists each file it refused and why.

#### `ModuleImport.versioned`

- Imports a module file again when its digest changes, once per digest, and fails with `ModuleImportBudgetError` when the process already holds the allowed number of versions or modules. Imported versions are never unloaded, so reaching a cap needs a restart. [#1789][#1789]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1789]: https://github.com/spencerbeggs/effected/pull/1789

## 0.29.0

### Features

#### Load an optional dependency with `ModuleResolution.loadOptional`

- `ModuleResolution.loadOptional(specifier, { from, esm })`, from `@effected/commands/node-sync`, loads a package the program works without, such as a native SDK in `optionalDependencies`. It answers the module namespace, or `Option.none()` when the package is not installed.

```ts
const sdk = yield* ModuleResolution.loadOptional("@acme/scanner", {
  from: import.meta.url,
  esm: import.meta.resolve,
});
```

- An installed package that does not load fails with `ModuleLoadError`. Its `reason` is `"unresolvable"` or `"loadFailed"`, and its `code` is the thrown error's code, such as `ERR_DLOPEN_FAILED`. A missing module that the package itself imports is `"loadFailed"`, not "not installed".
- The error's message holds none of the module's own text, which may name install paths. `Redacted.value(error.underlying)` reads what was thrown.

### Bug Fixes

- The dynamic import in `ModuleResolution.load` is marked `webpackIgnore`, so a webpack build leaves it to run as written. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.28.0

### Breaking Changes

#### `Run.stream` fails on a failed exit and bounds every line

- `Run.stream` now reads its child's exit. A stream used to end quietly however the child ended. After the last line, a zero exit ends it, a non-zero exit fails it with `CommandFailedError` of kind `"nonZero"` (carrying `exitCode`), and a signal the run did not send fails it with kind `"signaled"` (carrying `signal`). The compiler does not find this: a stream whose consumer ignored a failing child compiles as before and now fails at its end.

- The stream's error type is now `RunStreamError`, a new export: `CommandFailedError` kinds `"nonZero"`, `"spawn"`, `"signaled"` and `"timeout"`, and `CommandOutputError` kind `"tooLarge"`. It used to be `RunSpawnError`, which is now `Run.detach`'s alone, so a function typed `(error: RunSpawnError) => ...` that handles the stream's failure stops compiling.

- **Migration:** visit every `Run.stream(` call.

- A child that may legitimately exit non-zero (a linter that reports through its exit, a `grep` that matched nothing) recovers the exit on the stream, after the lines:

```ts
stream.pipe(
  Stream.catchIf(
    (error) => error._tag === "CommandFailedError" && error.kind === "nonZero",
    () => Stream.empty,
  ),
)
```

- A failed exit that should fail the caller needs nothing. The error carries no `stdout` or `stderr`, because the lines already reached you; pass `includeStderr: true` and keep what you need from the lines.

- A handler typed with `RunSpawnError` is retyped as `RunStreamError`, with an arm for each kind.

- Every line is bounded too. A line longer than `maxLineBytes` (default 16 MiB, counted in bytes before decoding) fails the stream with `CommandOutputError` of kind `"tooLarge"`: the lines before it are emitted first, the long line is not truncated, and the child is stopped. A child that writes megabyte lines on purpose, such as a minified bundle, needs `maxLineBytes` raised.

### Features

- `RunStreamOptions` is the new type of `Run.stream`'s second argument: `includeStderr` as before, plus `timeout`, `killGrace` and `redact` with their `RunOptions` meanings (`redact` also scrubs each emitted line), plus `maxLineBytes`
- A consumer that stops reading early now has the child stopped and its exit waited for, under `killGrace` when one applies, so an abandoned stream leaves no child behind
- `ScriptedSpawner` scripts a stream as a list of chunks, each emitted separately, and a `{ data, delay }` chunk arrives once its delay passes on the Effect `Clock`, so `TestClock` drives it; the chunk type is the new `ScriptChunk` export

### Bug Fixes

- `ScriptedSpawner`'s `kill` of a child that has already ended now fails with a `PlatformError` and records no signal in `SpawnRecord.kills`, as the Node backend's `kill` does; `kills` lists only signals a running child received [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.27.0

### Breaking Changes

#### `RunOptions.timeout` runs from the spawn and waits for the child to exit

- The ceiling now runs from the moment the child is spawned, on the Effect `Clock`, so a `TestClock` drives it. When it expires the run sends the command's kill signal (`SIGTERM` by default), keeps draining the child's output, waits for the child to exit, and only then fails with `CommandFailedError` of kind `"timeout"`. Before, the run failed as soon as the ceiling passed and closed the child's scope behind it.

- A timeout error carries none of the child's output, so neither the error nor its message repeats what the child wrote.

- **Migration:** a run no longer fails at the ceiling while the child lives on. A child that ignores `SIGTERM` is sent `SIGKILL` after `RunOptions.killGrace`, five seconds unless set; a command's own `forceKillAfter` bounds the wait instead when no `killGrace` is set. Pass `killGrace: Duration.infinity` to wait for the child without limit.

#### `ScriptedSpawner` kills a hanging process

- `kill` on a `hang: true` process now ends it as `Signaled` with the signal sent, unless the process lists that signal in `trap`; `isRunning` is true until a kill ends it. Before, `kill` did nothing and `isRunning` was always false. A test that relied on a hanging process outliving a kill must trap the signal.

#### `CommandFailedError` tells a child a signal ended from one that never started

- A child that a signal the run did not send ends (its own `kill -KILL $$`, the OOM killer, another process) now fails every `Run` member that reports failures with `CommandFailedError` of kind `"signaled"`, its `signal` set and both captured streams carried, redacted. `Run.succeeds` answers `false` for it, as before. Before, it failed with kind `"spawn"`, the same kind a missing binary or a bad `cwd` gets, with core's `PlatformError` as its `cause`. A child the run's own `timeout` stops stays kind `"timeout"`, and an output overflow stays `CommandOutputError` of kind `"tooLarge"`.

- `RunOnce.commandSync` does the same: a command a signal ended fails with kind `"signaled"` and its `signal` set, where it failed with kind `"nonZero"` and no `exitCode`. A runner that reports an `error` beside the signal, as `spawnSync` does for its own timeout, still fails with kind `"spawn"`.

- **Migration:** `kind` gains a member, so an exhaustive `switch` over it no longer compiles until it handles `"signaled"`. Code that treated `"spawn"` as "could not run" no longer sees signal exits there, and code that read a `RunOnce.commandSync` `"nonZero"` with no `exitCode` as a signal exit no longer sees one; read them from `"signaled"`. `Retry.isTransient` now judges a signal exit by the transient patterns over what the process wrote, as it does a non-zero exit, where a signal exit used to count as a retryable spawn failure.

#### No span receives the child's output, and a command error's `message` no longer repeats it

- Nothing a child printed now reaches what an `effected.commands.*` span receives: not its attributes and not its exit, failed or successful. A span ends with the exit of the effect it wraps, and a tracer may inspect or serialize that exit object, not only render its message, so before this a failing child's output reached an exporter through the error's `stdout` and `stderr`, and a successful run's output through its value (`Run.collect`'s `CommandOutput`, `Run.text`'s text, `Run.json`'s decoded value).

- Every `Run` span (`collect`, `collectTee`, `bytes`, `text`, `lines`, `json`, `jsonLine`, `exitCode`, `succeeds`, `detach`) now ends with an empty token in place of the success value, and, when the run fails, with a stand-in error of the same `_tag`, `kind`, message, command, redacted arguments, exit code and signal that carries no captured stream and no `"notJson"` or `"schema"` `cause` (the parse or decode failure, whose text can quote the line that failed). The span still covers the child's whole run and still ends as a failure, and it ends with the stand-in even when an interruption of the caller is pending. `RunOnce.run`'s span does the same for its work's value and for a command error the work fails with, and `ToolDiscovery.resolve`'s span ends without the `ResolvedTool` and with a `ToolVersionMismatchError` whose versions read `***`, because each version is read out of what a probe printed.

- `CommandFailedError.message` and `CommandOutputError.message` now name the command (its arguments redacted), the kind, and the exit code or signal, and nothing the child wrote. Before, both ended with the last 2000 characters of captured stderr (`CommandFailedError` fell back to stdout).

- The caller still receives the real value and the whole error: the captured streams are on the error's `stdout` and `stderr` fields, redacted as before, and a `"notJson"` or `"schema"` failure keeps its `cause`. Once the caller holds the output, its own spans and logs are its responsibility.

- **Migration:** code that matched on or displayed the output through `message` reads `error.stderr` or `error.stdout` instead, or calls `error.messageWithOutput()` for the old line in its own log. A test or custom tracer that read a `Run` span's exit value, or the captured streams on its error, reads the caller's result instead.

#### Each `Run` member declares only the failure kinds it can raise

- The error channel of each `Run` member is now a named alias that lists exactly the kinds that member can raise, where every member but `Run.succeeds` declared `CommandFailedError | CommandOutputError` (and `Run.stream` and `Run.detach` `CommandFailedError`):

| Member | Declared failure | `CommandFailedError` kinds | `CommandOutputError` kinds |
| :-- | :-- | :-- | :-- |
| `collect`, `collectTee`, `exitCode` | `RunCollectError` | `spawn`, `signaled`, `timeout` | `tooLarge` |
| `text`, `lines`, `bytes` | `RunTextError` | all four | `tooLarge` |
| `json` | `RunJsonError` | all four | all three |
| `jsonLine` | `RunJsonLineError` | `spawn`, `signaled`, `timeout` | all three |
| `stream`, `detach` | `RunSpawnError` | `spawn` | none |

- The values are the same `CommandFailedError` and `CommandOutputError` instances as before: `catchTag`, `instanceof` and every field work unchanged, and no runtime behaviour moved. The static factories narrow the same way: `CommandFailedError.nonZero` returns `CommandFailedErrorOf<"nonZero">`, and likewise `spawn`, `signaled` and `timedOut`.

- **Migration:** an exhaustive `switch` on `kind` drops the arms for kinds its member never raises (`"nonZero"` after `Run.collect`, `"notJson"` and `"schema"` after anything but `Run.json` and `Run.jsonLine`): they no longer compile. The aliases are unions with one member per kind, so a `switch` narrows the error itself, and its `default` arm writes `error satisfies never` (`error.kind satisfies never` no longer compiles there, because the error is already `never`). A function typed to take the whole `CommandFailedError` still accepts every narrowed value.

### Features

- `CommandFailedError.signaled` builds the `"signaled"` error from a command, the signal and the captured streams.

- `SyncRunResult` gains an optional `signal`, the signal that ended the process, which `nodeRunSync` fills from `spawnSync`'s result. A hand-written `SyncRun` sets it to have `RunOnce.commandSync` report a signal exit as `"signaled"`.

- `RunOptions.killGrace` bounds how long a stopped child has to exit after its first signal before its process group is sent `SIGKILL`. Under a `timeout` it defaults to `DEFAULT_KILL_GRACE`, five seconds, unless the command sets its own `forceKillAfter`; an explicit value always wins. It applies when the timeout expires and when captured output passes `maxOutputBytes`, and it runs on the Effect `Clock`.

- `CommandFailedError` gains an optional `signal`, the signal that ended a timed-out child, and an optional `escalated`, whether `SIGKILL` was needed, present whenever the run held a kill grace. The error message says when the child was killed after the grace.

- `ScriptedSpawner` gains `ScriptResult.trap`, a list of signals a hanging process ignores, the shape of a child that ignores `SIGTERM`, and `SpawnRecord.kills`, the signals the handle's `kill` was called with in call order.

- The timeout path emits a debug span, `effected.commands.deadline.stopChild`, carrying the stop reason and whether it escalated.

- `CommandFailedError.messageWithOutput()` and `CommandOutputError.messageWithOutput()` render the `message` followed by the last 2000 characters of captured stderr (for `CommandFailedError`, stdout when stderr holds no text), for a caller that wants the output in its own log line.

- `OutputVeil` keeps what a child printed out of a span of your own that encloses a `Run` call. Pass `OutputVeil.veil(standIn)` as the last argument of `Effect.fn` and wrap the function in `OutputVeil.unveiled`, or pipe `veil` before `Effect.withSpan` and `OutputVeil.unveil` after it: the span ends with an empty token in place of the value and with `standIn`'s output-free error in place of each failure, while the caller receives the very value and error the code produced. `OutputVeil.commandStandIn` is that stand-in for `CommandFailedError` and `CommandOutputError`, and the piece to reuse on your own error's `cause`. The veil covers the whole cause: `standIn` is applied to every failure and every defect, so a failure that reaches the span as a defect (core elects every failure beside a dying finalizer to one) is stood in for too. A defect `standIn` does not recognise, and an interruption, pass as they are; let your `standIn` fall back to `OutputVeil.commandStandIn` rather than returning the value, because a command error your `mapError` never saw can arrive on its own.

- `OutputVeil.commandStandInCause(cause)` maps a whole cause through `OutputVeil.commandStandIn`: each command error, typed failure or defect, becomes its output-free stand-in, each reason keeps its kind and annotations, and interruptions and other values pass as they are. Use it before a cause goes to a log line, a defect record or a span `OutputVeil` does not cover, since a command error can arrive as a defect that carries its captured streams.

- `OutputVeil.catchCauseAlways(f)` is `Effect.catchCause` whose handler a pending interruption cannot skip, in data-first and pipeable forms. The work stays interruptible and only the handler does not. Use it for a mapping of a cause that must run, such as `OutputVeil.commandStandInCause`: `Effect.onExit` and `Effect.onError` also run, but they cannot replace the cause.

- `CommandFailedErrorOf<K>` and `CommandOutputErrorOf<K>` name an error narrowed to the kinds in `K`, and `RunCollectError`, `RunTextError`, `RunJsonError`, `RunJsonLineError` and `RunSpawnError` name each `Run` member's failure, so a caller can type its own mapping function against exactly what it handles.

### Bug Fixes

- A run whose spawn scope also holds a finalizer that dies while it closes still fails classified. Core puts the finalizer's defect beside the run's own failure and elects that failure to a defect, which used to carry the run's internal failure out of `Run` unclassified, with a signalled child's captured output on it, into the span and to the caller. The run's failure is now classified wherever it sits in the cause and keeps the kind core gave it: the caller's cause holds the same `CommandFailedError` or `CommandOutputError` it would have failed with, as a defect, beside the finalizer's own defect. No span of the package (`Run`, `RunOnce.run`, `ToolDiscovery.resolve` and `isAvailable`) receives the output either way.
- The same run with an interruption of the caller pending as the finalizer dies no longer hands the child's output to the span or the caller. Core runs no recovery handler of an interruptible region once an interruption is pending, which skipped the run's classification and its span's stand-in and let the internal failure out with the captured streams on it. `Run` now classifies and stands in where an interruption cannot skip them, so the span ends with `Die(stand-in), Die(finalizer defect), Interrupt`, and the caller receives the same stand-ins: under that coincidence the caller gets no output, because the swap back to the real error outside the span is skipped too. The run's internal failures also hold no captured output any more, so one that left `Run` unclassified by some other path would carry nothing the child wrote. `OutputVeil.veil` maps the same way, so a span of your own wrapped with it keeps its stand-in under a pending interruption.

### Documentation

- `RunOptions.killGrace` says that it also bounds an interruption from outside the run (a caller's own `Effect.timeout`, a fiber interrupt): the run copies the grace onto the command as its `forceKillAfter` when the command sets none, with or without a `timeout`.
- `Run.collect` carries a recipe for a child whose stdout is read and bounded while stdin and stderr are ignored, so stderr never counts against `maxOutputBytes`, with an explicit `timeout` and `killGrace`. [#1679][#1679]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.26.0

### Features

- `ScriptedSpawner`'s `ScriptResult` gains `signal`, which scripts a process that a signal ended: `exitStatus` resolves to `Signaled` and `exitCode` fails with a `PlatformError`, as a platform backend reports one

### Maintenance

- The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.25.0

### Features

#### `@effected/commands/node-bounded`

- A new subpath exports `runBounded`, which runs one command to completion under a deadline with its captured output capped and returns a value saying how it ended (`Exited`, `Killed`, `TimedOut`, `Stopped` or `SpawnFailed`). It imports only `node:` built-ins, so a hook or launcher can use it without loading the Effect runtime.

```ts
import { runBounded } from "@effected/commands/node-bounded";

const result = await runBounded("git", ["status", "--porcelain"], { timeoutMs: 30_000 });
if (result._tag === "Exited" && result.code === 0) console.log(result.stdout);
```

- Closes #1561, with the `@effected/git` and plugin changes. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.24.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.commands` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.commands.Module.operation`: `Run.collect` is now `effected.commands.Run.collect`. Span attributes and log annotations move to `effected.commands.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :-- | :-- |
| `command` | `effected.commands.command` |
| `argc` | `effected.commands.argument_count` |
| `tool` | `effected.commands.tool_name` |
| `source` | `effected.commands.tool_source` |
| `runOnce.key` | `effected.commands.run_once_key` |
| `runOnce.outcome` | `effected.commands.run_once_outcome` |

- For a command run through a shell (`shell: true` or a shell path), `effected.commands.command` is the fixed marker `(shell)` instead of the command line, which could carry secrets.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### Features

- New metrics `effected.commands.spawn.count` (child processes that ended, tagged `exit_class`: `zero`, `nonzero`, `signal` or `cancelled`) and `effected.commands.spawn.duration` (seconds from spawn to end) [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.23.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

#### ScriptedSpawner handles report an exit status

- A `ScriptedSpawner` handle now carries `exitStatus`, which core's `ChildProcessSpawner` handle requires: it resolves to an `Exited` status holding the scripted exit code (or never, under `hang: true`), the same code `exitCode` resolves to. A scripted run never ends on a signal.

## 0.22.0

### Breaking Changes

- The yarn case is removed from `LocalExec`: `Launcher` is `npm`, `pnpm` or `bun`, and `LocalExec`'s prefixes no longer cover yarn.

## 0.21.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.20.1

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.20.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.19.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### ScriptedSpawner records Redacted arguments

- `SpawnRecord.args` is now `ReadonlyArray<CommandLine.Word>` (`string | Redacted<string>`) and `SpawnRecord.env` values may be `Redacted<string>`. A `Redacted` argument stays the `Redacted` object, so a record never holds a secret as text; code that treats `args` as `string[]` stops compiling. Normalise with `args.map(String)` or assert on the `Redacted` itself. A `SpawnScript` still receives `ReadonlyArray<string>` and sees `"<redacted>"` for a `Redacted` argument. `Run.extendEnv` also accepts `Redacted` values. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.18.0

### Features

- `Run.bytes` returns a command's stdout undecoded, NULs and invalid UTF-8 kept, with `Run.text`'s exit, timeout and capture semantics. Redaction scrubs stderr and errors, never the returned bytes.

- `Run.setKillOptions` is a dual combinator that sets `killSignal` and `forceKillAfter` on any command, pipelines and `ResolvedTool` commands included. `forceKillAfter` bounds a timeout against a tool that ignores SIGTERM.

- `LocalExec.command(launcher, binary, args, { kind, cwd })` builds a ready core command from the canonical prefix table; an empty or flag-like binary throws.

- `RunOnce` gains a serialize-only `mode`: every caller runs the work in turn under the lock and no done marker is read, trusted or written.

- Closes #1138. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.17.0

### Features

- `RunOnce` is a cross-process run-once lock with a sync driver (`runSync`, `commandSync`, hosts from `./node-sync`) and an Effect driver (`RunOnce.run`, needing `FileSystem` and `ProcessLiveness`). Stale owners are taken over through a breaker file, and a wait timeout falls through as `RanUnserialized`. `windowsVerbatimArguments` is passed through to `spawnSync`.
- `PrebuiltBinary.resolveSync` resolves a platform package from `optionalDependencies` and fails with `unsupportedTarget`, `notInstalled`, `binaryMissing` or `unresolvable`; `./node-sync` supplies `nodePrebuiltHost`.
- `LocalExec.parse(argv)` is the inverse of `LocalExec.prefixes`.
- `ModuleResolution` (`./node-sync`) resolves a package from a given root, detects a stale install and loads through an injectable importer.

### Bug Fixes

- `RunOnce.run` could delete a rival's live lock after a non-EEXIST create failure. It now removes only a file it created, and no driver deletes after a failed write any more: a half-written lock is left to be taken over once older than `staleMs`. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.16.0

### Features

#### Synchronous tool discovery

- `makeToolDiscoverySync` builds a `ToolDiscoverySync` for callers that have no Effect runtime. It gives the same answers and the same caching as `ToolDiscovery`. It is configured with `ToolDiscoverySyncOptions` and a `SyncSpawn` function that returns a `SyncSpawnResult`, and it reports a `ToolSyncResolutionFailure` when a tool cannot be resolved.

- The new `@effected/commands/node-sync` subpath exports `nodeSpawnSync`, the Node `SyncSpawn` implementation.

#### Tool preference and argv

- `Tool.prefer` and `ToolPreference` choose between a project-local and a global tool. The default is local.
- `ResolvedTool.argv()` returns the argument vector that runs the resolved tool, launcher prefix included (`["pnpm", "exec", "biome", …]` for a local copy), for handing a command line to another runner.
- `LocalExec.contextFor()` returns the execution context for a known package manager as a plain value, optionally scoped to a directory.

### Bug Fixes

- A project-local probe now needs exit code 0 to count as found. Previously any tool read as locally present wherever the launcher (pnpm, npx, yarn, bun) existed, because `pnpm exec missing --version` starts and exits 1. Tools that were wrongly reported as local now fall through to the global probe or report as missing. Global probes are unchanged. Because a launcher returns the same exit code for a missing tool and for a tool that rejects its arguments, the probe's arguments must also succeed locally: a presence-only probe still runs `--version`, and `VersionNone` gains an optional `flag` for a tool that rejects it (`VersionNone.make({ flag: "--help" })`).

### Refactoring

- `Redaction.apply`, `applyArgs` and `scrubArgs`, `Retry.isTransient` and `transient`, and `Run.stream` are now static methods, and `Run.collect` and its siblings carry real signatures in the published declarations. Call shapes are unchanged. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.15.1

### Bug Fixes

- `VersionJson` tool-version probes decode stdout through Schema instead of `JSON.parse`, and follow only own properties, so a polluted prototype can no longer answer as a version. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.15.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.14.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.13.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.12.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.11.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.11.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.10.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.9.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.8.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.7.2

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.7.1

### Other

- `Run.collect`'s TSDoc now states which arms of its error union are reachable under which options: a no-options call has exactly two failure modes (`CommandFailedError` kind `"spawn"`, `CommandOutputError` kind `"tooLarge"`), setting `timeout` adds kind `"timeout"`, kind `"nonZero"` never fires from `collect` (a non-zero exit is a result), and kinds `"notJson"` / `"schema"` are exclusive to `Run.json` / `Run.jsonLine`. Kind `"spawn"` is documented as the catch-all it is — it absorbs every `PlatformError`, including one raised after the child started. `Run.collectTee` shares that reachability, but notes the tee adds a second *source* for `"spawn"`: a failing `Stdio` sink. The union stays as-is; this is the documentation fix issue #653 proposed so consumers can see at a glance what a catch must actually handle. [#710][#710]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#710]: https://github.com/spencerbeggs/effected/pull/710

## 0.7.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.6.1

### Documentation

- Documents `Run.collect` as the kit's one spawn-and-collect implementation: the public, maintained, bounded-memory alternative to hand-rolling a triple-collect (stdout, stderr, exit code) for a subprocess. `@effected/git`'s README now points consumers here for a git command `Git` itself does not expose, rather than at `@effected/git`'s own private `internal/run.ts`, which stays a deliberately parallel, unexported implementation (#628). [#654][#654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#654]: https://github.com/spencerbeggs/effected/pull/654

## 0.6.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.1

### Bug Fixes

- `Run.jsonLine` now scans stdout lines from the end and takes the first line that both parses as JSON and decodes under the schema, instead of requiring the last non-empty line to decode. A child that writes after its payload — for example a pnpmfile hook logging from `process.on("exit", ...)` — no longer displaces the payload and fails the parse.
  - Noise is tolerated on both sides of the payload; any run whose last non-empty line decodes behaves exactly as before
  - When multiple lines decode, the last one wins — shape consumer schemas as a discriminated envelope (a required `ok` literal) so accidental log lines cannot satisfy them
  - When nothing decodes, the typed `CommandOutputError` keeps its near-miss diagnostics: kind `schema` with the last JSON-parseable line's decode failure as `cause` when at least one line parsed, kind `notJson` only when no line anywhere was JSON — exit code and both redacted streams still carried as context [#293][#293]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#293]: https://github.com/spencerbeggs/effected/pull/293

## 0.3.0

### Features

- Added `Run.jsonLine(command, schema, options?)`, a framing variant of `Run.json` for a child process that reports through a single JSON protocol payload on its final stdout line.

  Unlike `Run.json`, which parses the whole of stdout and requires a zero exit, `Run.jsonLine` takes the last non-empty stdout line — tolerant of noise before it, such as a subprocess-loaded hook's own logging — and parses it regardless of exit code, since a protocol payload typically discriminates success in-band.
  ```ts
  import { Run } from "@effected/commands";
  import { Schema } from "effect";

  const Payload = Schema.Struct({ ok: Schema.Boolean });

  const result = yield* Run.jsonLine(ChildProcess.make("node", ["script.js"]), Payload);
  ```
  `CommandOutputError` also gains optional `exitCode`, `stderr` and `stdout` context fields (`stderr`/`stdout` redacted), populated when `Run.jsonLine` fails so the exit code and captured streams are available as diagnostic evidence when no usable payload arrives.

  Both additions are additive; no existing surface changed. [#288][#288]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#288]: https://github.com/spencerbeggs/effected/pull/288

## 0.2.1

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.0

### Breaking Changes

- `ExecContext` gains a required `scriptPrefix: ReadonlyArray<string>` field —
  the argv prefix that runs a `package.json` script (`["npm", "run", "--"]`,
  `["pnpm", "run"]`, `["yarn", "run"]`, `["bun", "run"]`). Any code constructing
  `ExecContext.make(...)` directly must now supply it; code going through
  `LocalExec.layer(launcher)` gets it automatically.
  ```ts
  // Before
  ExecContext.make({ label: "pnpm", prefix, dlxPrefix, directory });

  // After
  ExecContext.make({ label: "pnpm", prefix, dlxPrefix, scriptPrefix, directory });
  ```

### Features

- `LocalExec.scriptPrefix(launcher)` returns just the script-runner prefix for
  a launcher.
- `LauncherPrefixes` is now exported, so a consumer can hold or pass the whole
  `{ prefix, dlxPrefix, scriptPrefix }` record without re-deriving its shape.
- `ExecContext.applyScript(command)` runs a `package.json` script by name,
  mirroring `apply` and `applyDlx`.

npm's script prefix is `["npm", "run", "--"]`, not `["npm", "run"]` — a bare
`npm run <script> --flag` silently claims `--flag` for npm itself instead of
forwarding it to the script; the other three launchers forward post-script
arguments without the extra `--`.

### Documentation

- `Run`'s class remarks now document that `Run.text` and `Run.lines` trim
  whitespace (not just a trailing newline), alongside the existing exit-code
  split between `Run.collect`/`exitCode`/`succeeds` (result-based) and
  `Run.text`/`Run.lines` (typed-failure-based). Output where leading whitespace
  is data — `git status --porcelain`'s status column — should be read from
  `Run.collect`'s untrimmed `stdout` instead. [#191][#191]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.1.0

### Features

- First release. Structured command running and CLI tool discovery over Effect
  core's `ChildProcessSpawner` — this package owns no subprocess vocabulary and
  no spawner backend; it adds the outcome, the policy and the tool-discovery
  layer on top of core's own `ChildProcess.Command`.
  ### `Run` — typed command output
  `Run.collect` / `Run.exitCode` / `Run.succeeds` report a non-zero exit as a
  result; `Run.text` / `Run.lines` / `Run.json` treat it as a typed
  `CommandFailedError`. `Run.extendEnv` merges environment variables onto a
  command **without** dropping the inherited parent environment (`PATH`,
  `HOME`, …) — the trap a bare core `setEnv` falls into. `Run.stream` and
  `Run.detach` round out the surface, plus `Redaction` (secret scrubbing by
  value or by flag heuristic) and `Retry` (transient-failure vocabulary for
  `Effect.retry`).
  ### `ToolDiscovery` — find a tool and know which one you got
  ```ts
  import { LocalExec, Run, Tool, ToolDiscovery } from "@effected/commands";
  import { NodeServices } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const program = Effect.gen(function* () {
    const discovery = yield* ToolDiscovery;
    const biome = yield* discovery.resolve(Tool.named("biome"));
    return yield* Run.text(biome.command("check", "."));
  });

  const AppLayer = ToolDiscovery.layer.pipe(
    Layer.provide(LocalExec.layerFor("pnpm", { directory: "/repo" })),
    Layer.provide(NodeServices.layer),
  );
  ```
  Presence is decided by whether the process ran, not by its exit code, so a
  tool whose `--version` exits 1 still counts as found. `LocalExec` is the
  narrow contract a workspace tool (`@effected/workspaces`) implements to teach
  `ToolDiscovery` how to run a package manager's own binaries.
  ### `ScriptedSpawner` — a public test double
  `ScriptedSpawner.make(script)` provides core's `ChildProcessSpawner` from a
  scripted response list and records every spawn (command, args, cwd, env,
  whether `unref` ran) for assertions in a consumer's own test suite. [#180][#180]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180
