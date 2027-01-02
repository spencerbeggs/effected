# `Run` combinators, options and errors

Load when: choosing a `Run` combinator for a specific shape of subprocess
output, tuning `Run.Options`, or classifying a `CommandFailedError`/
`CommandOutputError`.

## The combinator table

Every combinator below takes a core `ChildProcess.Command` plus optional
`Run.Options`, and require `ChildProcessSpawner` in `R` (`collectTee`
additionally requires `Stdio`):

| Combinator | Answers | Non-zero exit |
| --- | --- | --- |
| `Run.collect` | a `Run.CommandOutput` — stdout, stderr, exit code | a **result**, not an error |
| `Run.collectTee` | as `collect`, teeing both streams to `Stdio` live | a **result** |
| `Run.text` | trimmed stdout | typed `CommandFailedError` |
| `Run.lines` | trimmed, non-empty stdout lines | typed `CommandFailedError` |
| `Run.json` | stdout parsed as JSON and schema-decoded | typed `CommandFailedError` |
| `Run.jsonLine` | the LAST stdout line that both JSON-parses and schema-decodes | a **result** — it decodes regardless of the exit code |
| `Run.exitCode` | just the exit code, however much the child prints | a **result** |
| `Run.succeeds` | did it run and exit zero? | never fails — answers `false` |
| `Run.stream` | decoded stdout lines as they arrive, each bounded by `maxLineBytes` | typed `CommandFailedError` at the stream's end, after every line |
| `Run.detach` | spawn, unref, return the pid | never reported: it fails only if it never started |
| `Run.detachSettled` | `Option` of the pid, after watching the child for `settle` | typed `CommandFailedError`, if it ends within the window |

`exitCode` and `succeeds` read the child's output to its end and drop it, so
neither fails `"tooLarge"`, and `maxOutputBytes` does not stop the child. Give
them a `timeout` when the child may never end.

If a consumer still writes `JSON.parse(output.stdout) as X`, reach for
`Run.json` instead — it decodes through a `Schema.Codec` and distinguishes
a `"notJson"` failure from a `"schema"` failure rather than collapsing both
into one `reason` string.

## Trap 1 — a non-zero exit is a RESULT, not an error, for exactly four combinators

`collect`, `exitCode`, `succeeds` and `jsonLine` report the exit code — this
is core's own contract: the spawner's exit-code member succeeds with any code.
`text`, `lines` and `json` treat a non-zero exit as a typed
`CommandFailedError` (`kind: "nonZero"`) instead. The split is deliberate — do
not "fix" either half to match the other.

## Trap 1b — `Run.jsonLine` is FRAMING, not a lenient `Run.json`

`jsonLine` splits stdout on `\r?\n`, drops whitespace-only lines, scans **from
the end**, and takes the first line that both JSON-parses and decodes under the
schema. That tolerates a child's own logging on **both** sides of the payload —
a banner before it and an exit-hook line after it. Three consequences:

- **If several lines decode, the last one wins.** A child must not emit two
  schema-valid lines, and a protocol envelope should be discriminated (a
  required `ok` literal) so an accidental log line cannot satisfy it.
- **It parses regardless of the exit code**, because a protocol payload
  discriminates success in-band and outranks the code: a child that crashed
  *after* flushing its result still reported. Want exit-code semantics over
  whole-stdout JSON? That is `Run.json`; the two are not interchangeable.
- **Nothing decoding anywhere is a typed `CommandOutputError`** carrying the
  exit code and both redacted streams — `kind: "schema"` with the last
  JSON-parseable line's decode issue as `cause` when at least one line parsed,
  `"notJson"` only when no line anywhere was JSON.

`@effected/workspaces`' `ConfigDependencyHooks.layerSubprocess` is the in-kit
consumer, and adopting `jsonLine` deleted a hand-rolled copy of this framing —
**do not re-hand-roll last-line parsing at a call site.**

## Trap 2 — collecting streams sequentially deadlocks

Reading stdout, stderr and the exit code sequentially **deadlocks** the
moment either OS pipe buffer fills: the child blocks writing to a full pipe
while the reader that would drain it is still waiting on the other stream.
`Run`'s internal collection reads all three under unbounded concurrency for
exactly this reason. A mocked spawner over in-memory streams **cannot**
reproduce this — pressure has to be on both OS pipes at once — so the
dual-stream backpressure e2e test that proves it must never be deleted, and
a unit-only suite can never stand in for it.

The trap is in reading a **handle** yourself. Core's spawner convenience
members drain what they do not return: `exitCode` reads and discards stdout
and stderr until the process exits, and `string` / `lines` /
`streamString` / `streamLines` discard stderr unless `includeStderr` is set,
so a command that floods the unread pipe still completes. On a handle, an
output `Sink` configured for `stdout`, `stderr` or an output fd receives data
**only while that handle stream is consumed** — the stream emits the sink's
results — so an unread stream starves its sink and fills the pipe just the
same.

## Trap 3 — `collectTee` is a separate combinator, not an option

Only `collectTee` requires core `Stdio` in `R`. An option cannot vary the
`R` channel — a boolean echo flag on `collect` would tax every plain caller
with a `Stdio` requirement it never uses. `collectTee` still collects while
echoing; it is not merely a live-output variant.

## Trap 4 — `Run.detach`: unref BEFORE the scope closes

The Node backend tracks whether a spawned handle has been unref'd, and its
scoped release **skips the kill** for an unref'd child — so the ordering
inside `detach` is the entire point: unref, then let the scope close.
Reversed, the child dies with the scope. The e2e suite pins this both
ways — an unref'd child survives well past scope close, and a plain scoped
spawn with no unref is dead by the same point, so the survival assertion
alone can't pass by accident.

**Not in `Run`, with named homes elsewhere:** signalling a bare pid later —
no handle survives an Actions main→post process boundary, and the signal
call needs a process-global import a main entry may not take; home is
`@effected/github-actions`'s `DetachedProcess`, see [action state and secrets](../../../actions/references/state-and-secrets.md).
A detached child's output goes to a log file with core alone: `stdout` and
`stderr` on `ChildProcess.CommandOptions` take the descriptor of a file you
opened, which the command hands to the child. Close your own copy once the child
has started. `DetachedProcess.spawn` in `@effected/github-actions` does exactly
this.

### `Run.detachSettled`: did it fail at once?

`Run.detach` never sees a child that starts and fails straight away.
`Run.detachSettled(command, { settle })` watches it for `settle` (required, read
on the `Clock`), and answers whichever comes first: exit zero is `Option.none()`;
a non-zero exit or a signal is `CommandFailedError` of kind `"nonZero"` or
`"signaled"`; still running at the end of the window is `Option.some(pid)`, and
how it ends later is not reported. A process that never starts is `"spawn"`.
Still running is not proof the child works. It unrefs as soon as the child
starts, so an interruption during the window leaves the child running too. A
`stdin`, `stdout` or `stderr` the command leaves unset is `"ignore"`, and nothing
the child writes is read; `Run.detach` does the same. A `"pipe"` the command
sets is kept and has no reader, so a child that fills it blocks.

```ts
const open = (url: string) =>
  Run.detachSettled(ChildProcess.make("xdg-open", [Redacted.make(url)]), { settle: "3 seconds" }).pipe(
    Effect.catchTag("CommandFailedError", (error) => Effect.logWarning(`no browser was opened (${error.kind})`)),
  );
```

### A detach error holds the command's arguments

For both `detach` and `detachSettled`, the error's `args`, and the `message` that
renders them, have only the values of flags that look like secrets removed, and
its `cause` (a spawn failure's) shows no more of the command than `command` and
`args` do: a plain argument is in all three. The member's span ends with the
same. Pass a sensitive argument, a URL with a token in it included, as a
`Redacted`, which none of the three shows. A shell string is the `command`
itself and is held whole. On a member that takes `redact`, a match is scrubbed
from the error's `command` and a failed start's `cause` too.

## Trap 5 — `Run.Options` carries only what a core `Command` cannot

```ts
// Run.Options
export interface Options {
  readonly timeout?: Duration.Input | undefined;   // no default
  readonly killGrace?: Duration.Input | undefined; // default Run.KILL_GRACE (5 s) under a timeout
  readonly redact?: ReadonlyArray<Redacted.Redacted<string>> | undefined;
  readonly maxOutputBytes?: number | undefined;    // default Run.MAX_OUTPUT_BYTES (16 MiB)
}
```

`cwd`, `env`, `extendEnv`, `stdin`, `shell` and kill signals are core
`ChildProcess.CommandOptions` fields with core combinators — build them
through the core `Command` API, never re-declare them on `Run.Options`.

One trap in that routing: a bare core `setEnv` call never sets `extendEnv`,
and the Node spawner resolves the child's environment as the merge only
when `extendEnv` is true — so setting one variable alone spawns a child
whose **entire** environment is that one variable (no `PATH`, no `HOME`).
Route "add env vars on top of the parent environment" through
`Run.extendEnv({ VAR: x })`, which merges (new values win) and forces
`extendEnv: true`, recursing into pipelines. Reserve bare `setEnv`/
construction options for a deliberately hermetic environment.

`timeout` has **no default** — an install and a quick status probe cannot
share a ceiling — and expiry folds into `CommandFailedError { kind:
"timeout" }` rather than widening every caller's error channel with a
platform timeout type. The ceiling runs from the spawn on the Effect `Clock`
(a `TestClock` drives it): at expiry the run sends the command's kill signal,
keeps draining, waits for the exit, then fails.

`killGrace` is how long a child has after that first signal before its process
group is sent `SIGKILL`; it also applies when captured output passes
`maxOutputBytes`, except for `exitCode` and `succeeds`, which that cap does
not stop: there only the `timeout` starts the grace. Under a `timeout` it defaults to `Run.KILL_GRACE`, five
seconds, unless the command sets its own `forceKillAfter`, which then bounds
the stop alone. An explicit value wins; `Duration.infinity` waits without
limit. The run holds the grace on the `Clock`
and the error says in `escalated` whether `SIGKILL` was needed. Native time
stays in three places: core's one-second wait on the process group after
each signal, a command's own `forceKillAfter`, and the scope release when an
interruption from outside closes the run.

**The grace also bounds an interruption from outside the run** (a caller's
own `Effect.timeout`, a fiber interrupt, a parent scope closing), when it is
an explicit `killGrace`, with or without a `timeout`, or the default under one. That path does not go through the run's stop: it
closes the run's scope, whose release sends the command's kill signal and
escalates only on the command's `forceKillAfter`. So the run copies the grace
onto a command that sets none, and a child that ignores `SIGTERM` is sent
`SIGKILL` after it however the run ends. With no `killGrace`, no `timeout` and
no `forceKillAfter` of the command's own, an interrupted run waits for such a
child without limit.

A child whose stdout you read and bound, with stdin and stderr ignored so
stderr never counts against `maxOutputBytes`, an explicit `timeout` and an
explicit `killGrace`:

```ts
const version = (file: string) =>
  Run.collect(ChildProcess.make(file, ["--version"], { stdin: "ignore", stderr: "ignore" }), {
    maxOutputBytes: 1024,
    timeout: "30 seconds",
    killGrace: "2 seconds",
  }).pipe(
    Effect.map((output) => (output.exitCode === 0 ? output.stdout.trim() : undefined)),
    Effect.catchTag("CommandFailedError", (error) => {
      switch (error.kind) {
        case "spawn":
        case "signaled":
        case "timeout":
          return Effect.succeed(undefined);
      }
    }),
  );
```

The run fails `CommandOutputError` of kind `"tooLarge"` the moment the 1025th
byte arrives, which `catchTag("CommandFailedError", ...)` leaves in the
channel.

## Trap 6 — `Run.text` trims; that silently corrupts column-oriented output

`Run.text` trims **leading and trailing** whitespace, not just a trailing
newline. That's the right shape for "the value of one line of output" and
the wrong shape for anything whose columns start with whitespace — a
leading-space status column in porcelain-style output is exactly this
shape, where the leading space *is* the status, not padding. `Run.text`
silently eats it, and a caller that substring-parses the trimmed result
reads the wrong field for every entry whose status column was a space.
Route fixed-column, whitespace-significant output through `Run.collect`
instead — its output is untrimmed — and parse the raw stdout directly
whenever column position carries meaning.

## Trap 7 — combining two spawner convenience members RE-EXECUTES the command

Core's `ChildProcessSpawner` convenience members are each derived from
their own spawn call — nothing in their signatures says so, and calling two
of them on the same command runs it **twice**. Idempotent commands hide it;
anything non-idempotent fails on the second run while the captured
output — reported as "the failure" — belongs to the first, successful
execution. When you need output AND exit code, use `Run.collect` (which
owns exactly this composition) or drop to the spawner directly and read
both from the **same** handle.

## Errors

`CommandFailedError` (`kind: "nonZero" | "signaled" | "spawn" | "timeout"`) is "the
command could not be run, or ran and failed": `"signaled"` is a child a signal the
run did not send ended, with `signal` set and the captured streams carried, and
`"spawn"` stays the missing binary, the bad `cwd` and a platform failure. Its
`.notFound` getter is the
structural "tool is not installed" signal, read by both `ToolDiscovery` and
`Retry`. `CommandOutputError` (`kind: "notJson" | "schema" | "tooLarge"`) is
"the command ran, but its output is unusable" — a genuinely separate
condition, because the process itself succeeded. It also carries **optional
`exitCode` / `stderr` / `stdout` context, already redacted**, filled in by the
combinators that parse independently of the exit code (`jsonLine`), so a bad
payload is diagnosable without re-running the command. Both carry `command`
(and `CommandFailedError` its `args`) **redacted**.

**`message` never carries what the child wrote.** It names the command, the
kind and the exit code or signal. Every `Run` member is a span and a span ends
with the run's exit, so a message that repeated stderr would reach an exporter
before any caller could catch the error. Read the output from `error.stderr`
and `error.stdout`. `error.messageWithOutput()`, on both classes, renders the
`message` followed by the last 2000 characters of captured stderr, for your own
log line (`CommandFailedError` falls back to stdout when stderr holds no text;
`CommandOutputError` uses stderr only). Keep that line out of a span and out
of an error message a span records. A `"timeout"` error carries no output. A
failure's `cause` is unchanged: for `"notJson"` and `"schema"` it is the parse
or decode failure, whose own text can quote the line that failed.

**A span's exit carries none of the output either.** A tracer may inspect or
serialize the exit a span ends with, so a `Run` span (every member but
`Run.stream`, which opens none), `RunOnce.run`'s and `ToolDiscovery.resolve`'s
end with a stand-in. The success value becomes an empty token. A failure
becomes an error of the same `_tag`, `kind`, message, command, redacted
arguments, exit code and signal, with no `stdout`, no `stderr` and, for
`"notJson"` and `"schema"`, no `cause`. `ToolDiscovery.resolve`'s
`ToolVersionMismatchError` reads `***` for both versions. The span still covers
the whole run and still ends as a failure. The caller receives the real value
and the whole error. From there the caller's own spans, logs and messages are
its own: an `Effect.fn` of yours that returns the output hands it to your span.

**`OutputVeil` does the same for a span of your own.** Put `OutputVeil.veil(standIn)`
last in the `Effect.fn` and wrap the function in `OutputVeil.unveiled`: the span ends
with an empty token or with what `standIn` makes of the error, and the caller gets
the real value and error. `OutputVeil.commandStandIn` is the stand-in for a command
error, for a wrapper error that carries one as its `cause`. A veil covers only the
span it is applied to; an error that carries output still reaches every span above it.

**A veil covers the whole cause, defects included.** When a finalizer dies as a
scope closes, core puts its defect beside the failure and elects the failure to a
defect too. Your `mapError`, `catch` or `catchTag` never sees an elected failure,
so your wrapper error is never built and the command error reaches the span on its
own, output and all. The veil applies `standIn` to every failure and every defect,
so make `standIn` fall back to `OutputVeil.commandStandIn` for any value it does not
own, never return the value. A defect `standIn` does not recognise passes as it is:
the veil cannot know what an arbitrary defect holds. To hand a whole cause on
without the output (a log line, a record of defects), pass it through
`OutputVeil.commandStandInCause`: every command error in it, failure or defect,
becomes its stand-in, and each reason keeps its kind and annotations.

```ts
const withoutOutput = (error: unknown): unknown =>
  error instanceof LintError
    ? LintError.make(error.cause === undefined ? {} : { cause: OutputVeil.commandStandIn(error.cause) })
    : OutputVeil.commandStandIn(error);
```

**Build a stand-in by listing the fields you keep, never by spreading the error.**
A `Schema.TaggedError`'s `cause` is non-enumerable, so `{ ...error }` silently
drops the `cause` you meant to keep and still copies every output field you
meant to drop. Name each field, as `withoutOutput` above does.

**Veil a generic `Effect.fn` inside its body.** Passing the veil as the last
`Effect.fn` argument and wrapping the result in `OutputVeil.unveiled` loses the
function's type parameters, so a generic member compiles only with casts. Run
the veil inside the generator instead, and `OutputVeil.unveil` each call from outside:

```ts
const veiled = OutputVeil.veil(withoutOutput);

const recordRunsSpan = Effect.fn("MyTool.recordRuns")(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  return yield* veiled(effect);
});

const recordRuns = <A, E, R>(effect: Effect.Effect<A, E, R>) => OutputVeil.unveil(recordRunsSpan(effect));
```

**Other kit packages ship their stand-ins.** `@effected/git`'s `Git.standIn`
(a `GitCommandError` or `SigningFailedError` without git's text) and
`@effected/npm`'s `CatalogResolver.standIn` (a catalog assembly or resolution
error, or a command error inside one) are total stand-ins for a span of yours
that encloses a `Git` or resolver call: each returns any value it does not own
as it is, so compose them with `OutputVeil.commandStandIn`, as in
`(error) => Git.standIn(OutputVeil.commandStandIn(error))`.

**`Run` classifies a failure wherever it sits in the cause.** A run whose spawn scope
also holds a dying finalizer still fails with the `CommandFailedError` or
`CommandOutputError` it would have failed with, as a defect beside the finalizer's
own. A `catchTag` cannot recover it, because core never recovers a failure beside a
defect, and no span receives its output. A caller that logs or records defects
receives the real error there, `stdout` and `stderr` included: map the cause
through `OutputVeil.commandStandInCause` before it goes anywhere.

**An interruption pending as that finalizer dies skips every recovery handler of
an interruptible region**: core drops the `Fail` reasons, keeps the `Die` reasons
and adds the interruption. `Run` classifies and veils where an interruption cannot
skip them, and so does `OutputVeil.veil`, but the swap back outside the span is
skipped. So under all three (a dying finalizer, a child a foreign signal ended, an
interruption pending) the span ends with `Die(stand-in), Die(finalizer defect),
Interrupt`, and the caller receives the same stand-ins, without the output. With
the interruption and no dying finalizer, the span ends with `Fail(stand-in),
Interrupt` and the caller with the interruption alone.

**Two interruptions read differently.** One pending when the run fails is the case
above. One that ends a running child means the run never fails: the span and the
caller both end with the interruption alone. Neither holds output.

**A mapping of the cause that must run is `OutputVeil.catchCauseAlways`.** It is
`Effect.catchCause` with the handler in an uninterruptible region, so a pending
interruption cannot skip it, and it is the only form that replaces the cause. The
work stays interruptible; only the handler does not, so keep it to a quick mapping.

```ts
const version = Run.text(ChildProcess.make("tool", ["--version"])).pipe(
  OutputVeil.catchCauseAlways((cause) => Effect.failCause(OutputVeil.commandStandInCause(cause))),
);
```

`Effect.onExit` and `Effect.onError` always run too, but they observe a cause and
cannot replace it: the effect keeps its own cause, and one the finalizer fails with
is added beside it. Use them for a log line or a record, with the cause passed
through `OutputVeil.commandStandInCause` first.

**When a plain `catchCause` of your own can be skipped** depends on what sits
between it and the call:

- **Applied directly to the call, with nothing between them,** no interruption is
  known to skip it while the cause holds the real error. One already pending when
  the run fails skips the swap back too, so the cause holds stand-ins. One that
  arrives while the fiber is interruptible replaces the failure in flight with the
  interruption alone. That is a reading of core and a sweep of interruption points,
  not a guarantee: check it against the `effect` you install.
- **With an uninterruptible region between them** (an `Effect.ensuring` or
  `Effect.onExit` finalizer, a scope closing, a release), an interruption that
  arrives in that region is pending when the failure leaves it. The handler is
  skipped and the cause holds the real error, captured streams included.

**An `Interrupt` in your cause does not mean the errors beside it are stand-ins.**
An interruption that arrives after the swap back leaves a command error that
arrived as a defect in place, with its streams, beside the interruption. Map every
cause you record, whether or not it holds an interruption.

### What each member fails with

Each member declares exactly the kinds it can raise, through an exported type.
The values are the same `CommandFailedError` and `CommandOutputError`
instances: `catchTag`, `instanceof` and every field work as before.

| Member | Declared failure | `CommandFailedError` kinds | `CommandOutputError` kinds |
| --- | --- | --- | --- |
| `collect`, `collectTee`, `exitCode` | `Run.CollectError` | `spawn`, `signaled`, `timeout` | `tooLarge` |
| `text`, `lines`, `bytes` | `Run.TextError` | all four | `tooLarge` |
| `json` | `Run.JsonError` | all four | all three |
| `jsonLine` | `Run.JsonLineError` | `spawn`, `signaled`, `timeout` | all three |
| `stream` | `Run.StreamError` | all four | `tooLarge` |
| `detach` | `Run.SpawnError` | `spawn` | none |
| `detachSettled` | `Run.DetachSettledError` | `spawn`, `nonZero`, `signaled` | none |

`Run.exitCode` declares `Run.CollectError` and never raises its `tooLarge`.
`Run.succeeds` never fails. `timeout` is raised only when the run sets `Run.Options.timeout`. The functions
that build one narrow the same way: `CommandError.nonZero` answers
`CommandError.CommandFailedErrorOf<"nonZero">`, and likewise `spawn`, `signaled` and
`timedOut`. `CommandError.CommandFailedErrorOf<K>` and `CommandError.CommandOutputErrorOf<K>` name an
error narrowed to the kinds in `K`, so a mapping function is typed against
exactly what it handles.

Each alias is a union with one member per kind, so a `switch` on `kind`
narrows the error itself, needs an arm for each kind the member raises and no
more (an arm for a kind it cannot raise does not compile), and ends with
`error satisfies never`. Write `error`, not `error.kind`: in the `default` arm
the error is already `never`.

```ts
const describe = (error: Run.CollectError): string => {
  if (error._tag === "CommandOutputError") return "output too large";
  switch (error.kind) {
    case "spawn":
      return "could not run";
    case "signaled":
      return "ended by a signal";
    case "timeout":
      return "timed out";
    default:
      return error satisfies never;
  }
};
```

A function typed to take the whole `CommandFailedError` still accepts every
narrowed value.
