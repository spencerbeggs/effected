---
type: Interface
title: actions-step-log
description: "The rendering contract of ActionLogger's step log: phases and steps, the quiet window, the held, live and failure forms, result marks, nesting, concurrency, and the five GitHub-log constraints they are built on."
status: draft
x-okfit-kind: runtime
resource: ../../packages/github-actions/src/ActionLogger.ts
tags:
  - architecture
  - dx
sources:
  - id: step-log-source
    resource: ../../packages/github-actions/src/internal/stepLog.ts
  - id: action-logger-source
    resource: ../../packages/github-actions/src/ActionLogger.ts
  - id: step-log-tests
    resource: ../../packages/github-actions/__test__
  - id: command-tests
    resource: ../../packages/github-actions/__test__/ActionLogger.command.test.ts
  - id: capped-lines
    resource: ../../packages/github-actions/src/internal/cappedLines.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T19:24:06Z
x-okfit-integrity:
  generated:
    body: 54f34aa2ab4fc261
---

# actions-step-log

## Contract

`ActionLogger` gives every kit action one readable log shape: one line per
step, the detail a click away, and live output when a step is slow enough
that someone needs to watch it. `phase(title, effect)`,
`step(name, effect, options?)` and the static `ActionLogger.command` and
`ActionLogger.recording` are the whole surface; `group`, `notice` and
`annotated` remain beside them. One renderer owns the console, the
group depth and the step state (a fiber-local reference), so nesting,
concurrency and the [`cli-kit`](../modules/cli-kit.md) group interplay have
one owner.[^step-log-source] It is the standard log for kit actions, and the
[GitHub Action canon](../conventions/github-action-canon.md) requires it.

## What the GitHub log can do

The shape is built on five constraints, so a builder does not rediscover
them:

- The log is append only: no line is rewritten, so there are no spinners.
- `::group::<title>` and `::endgroup::` fold their body; the title is fixed
  when the group opens and stays visible.
- Groups do not nest: a second `::group::` closes the first.
- A group cannot be opened automatically, so a folded failure is a hidden
  failure.
- ANSI colour renders, `::debug::` lines show only with runner debug on, and
  `::warning::` and `::error::` become annotations on the run summary.

## Phase and step

A **phase** is a plain bold heading, never folded outside a step; inside one it
is a heading line of the step's detail. It writes nothing when it ends and
changes no state. A **step** is the unit with a quiet window and a
result line. The result line is `<mark> <summary or name> · <duration>`.

The mark is derived: `✗` on failure or interruption, `⚠` when the step or
any step inside it logged a warning or an error, or a nested step failed and
was recovered from, and `✓` otherwise. The line counts warnings
(`⚠ peer check · 1 warning`). `StepOptions` carries `window`, `summary`
(a function of the **result**) and `failure` (a function of the `Cause`;
without it the line reads `<name> · <first line of the message>`, and an
interruption reads `<name> · interrupted`).

A step's life:

1. It starts silently. Its **detail** is every log line below `Warn`, `Debug`
   and `Trace` included whatever the ambient minimum level, plus every line a
   nested `group` or step writes, plus every line written straight to
   `Console` inside it (`cli-kit` renderers, a raw `Console.log`).
2. **Finishing inside its window** writes one folded group titled by the
   result line, the detail inside. A step with no detail is a plain result
   line, and a step with any detail folds, even only an argv and an exit
   line.
3. **Running past its window** (30 seconds by default) writes
   `… <name> is taking longer than <window>, showing live output`, then
   everything held so far, then each detail line as it happens, indented and
   unfolded, then a closing result line. A live step always closes, even with
   no detail.
4. **Failing**, in either mode, is never folded: the `✗` line, the detail
   indented beneath it, then the failure propagates and `Action.run` writes
   the error annotation. An interruption writes `✗ <name> · interrupted` the
   same way, with the held detail.

Warnings and errors are never held: they go out the moment they happen as
annotations and count against the step and every step around it. A workflow
command written to `Console` inside a step is not detail either: it goes out
at once, so an `::add-mask::` reaches the runner before the secret can appear
in any line, except a group command, which becomes a `▸ <title>` header
line. Of `Console`'s members only `log`, `info`, `debug`, `trace`, `warn`,
`error` and `dirxml` are captured as detail; `table`, `dir`, `count`, the
`time*` and the `group*` members print through at once. A `summary` or
`failure` function that throws falls back to the default text, so the step
still closes, and durations come from the monotonic clock.

## Windows, nesting and concurrency

- A window of zero streams from the start with the opening line `… <name>`.
  Runner debug (`RUNNER_DEBUG=1`) or an ambient minimum log level of `Debug`
  or lower makes every window zero.
- **Only the outermost open step has a window.** An inner step's window is
  ignored: it prints no "taking longer" line, opens no group, and renders as
  a result line inside the outer step's detail. When the outer step is live,
  inner result lines print as they finish.
- A step opened inside a raw `group` cannot fold, so it writes its result
  line with the detail indented beneath it.
- Concurrent steps past their windows interleave, and **the `[name]` prefix
  applies only while two or more steps are streaming at once**, naming each
  line's outermost step.
- Inside a step the group depth is at least 1, so `group` and `cli-kit`'s
  `Render.githubLog` and `Doc.print` write plain lines through
  `WorkflowCommand.GROUP_DEPTH_KEY`.
- A recovered inner failure makes every enclosing step `⚠`, and an outermost
  run in which any frame failed is written unfolded.
- A fiber forked inside a step that logs after the step ended is not
  dropped: its lines print as ordinary log lines, unindented and unprefixed.
- **Inside a step, the step's own logger replaces the installed loggers.**
  Every other logger the program installed (an OpenTelemetry exporter, a
  file logger) sees nothing logged inside a step; it sees only what is
  logged outside every step. A program that needs those entries elsewhere
  logs them outside the step.[^action-logger-source]
- Opening a step and arming its window is uninterruptible, with only the
  body interruptible, so an interruption at the start still writes the
  `✗ <name> · interrupted` line and never leaves a run streaming.

## Commands, masking and tests

A step can hold back only what reaches it. A child spawned with
`stdout: "inherit"` writes straight to the runner log and defeats the fold, so
`ActionLogger.command(command, { display?, collect?, drain? })` runs a child
with `$ <argv>` (secrets redacted), each stdout and stderr line as detail, and
`exit <code>` last. The `$` and `exit` lines are the kit's own, logged at
`Info`; the child's lines are written through `Console`, never Effect's
logger, so none becomes an event of the span the call runs in (core's
`tracerLogger` writes every log line emitted inside a span to that span) and
no other installed logger, an OTLP exporter included, receives them. A step
captures a `Console` line as detail just as it does a log line; outside a
step they print to the runner's log. They show when an `Info` line would: at
a minimum level above `Info`, or with no logger installed, they are not
written. By default it resolves `{ exitCode, stdout, stderr }`, each
stream collected whole and apart, so a caller can classify a failure from
either (npm writes its error code to stderr only). The collected text is not
redacted: the runner masks registered secrets in the logged lines, but a
caller quoting the returned strings scrubs them first.

- **`collect: false`** logs every line and keeps nothing: the call resolves
  `{ exitCode }` alone, and memory stays bounded by the 1 MiB line limit
  (below) however much the child writes. The result type follows the option
  (`ActionCommandResult` when collecting, `ActionCommandExit` when not); with
  `collect` decided at run time the result is the union, told apart by
  `"stdout" in result`.
- **`drain`** is how long reading continues after the child exits, 10 seconds
  by default, as `@actions/exec` waits, so a grandchild that inherited the
  pipes cannot hang the call. What it writes after that is not read. Zero or
  less stops reading as soon as the exit is seen, so lines the child wrote
  just before exiting may be lost; `Duration.infinity` reads until both pipes
  close.
- **A collected stream has a ceiling.** One stream that outgrows what a
  string can hold fails `CommandOutputLimitError`, naming the `stream` and the
  `limit`, and the child is stopped as the call's scope closes. Only the
  collecting path can raise it; `collect: false` fails with `PlatformError`
  alone.
- **`PlatformError`** covers a spawn that fails, a failure reading the output
  or the exit status after the child started, and a child ended by a signal.
  A non-zero exit is never an error.
- **A timeout is composed, not an option.** Wrapping the call in
  `Effect.timeout` interrupts it, which closes its scope and stops the
  child's process group with the command's own `killSignal` and
  `forceKillAfter`.

Both streams are decoded as UTF-8 text and written line by line, so a binary
stream needs the raw `ChildProcessSpawner` handle.[^command-tests]
[`git`](../modules/git.md)'s Debug transcript is not the same idea: it logs
each spawn's argv, exit code, duration and stream sizes, never git's text.
What git printed reaches the step log only from `Checkout`: a step that fails
with an error carrying output (`GitCommandError` through its
`messageWithOutput()`) writes that output's tail, scrubbed and neutralized,
beneath its red line through `Console`, and a recovered failure (a cleanup or
listing step that warns and continues) writes it beneath its warning line
the same way. An error that carries no output, such as an `UnknownRefError`
for a ref the remote lacks, writes nothing beneath its line, so git's
`couldn't find remote ref` text does not appear.

Every line passes through `CommandNeutralizer.text`, so no detail line can be
a workflow command. Masking needs no logger change: the runner masks every
registered secret in every line it prints, held or live, so the requirement is
that a secret is registered (`Secret.mask`) before it can appear in any line.

**An over-long line is cut, never refused.** A line from the child longer
than 1 MiB of text (1,048,576 UTF-16 code units) is written as several detail
lines: the first holds the line's first 1 MiB as written, and each later piece
starts with `↪` (U+21AA) and a space and holds the next 1 MiB or less, so a reader
sees the whole line and where each cut fell. A cut never splits a surrogate
pair (it falls one code unit short instead). Each piece is a line of its own
for every rule above: it is indented, prefixed while two steps stream, and
neutralized, so a piece that begins `::` or a `##[` divided by a cut is never
a workflow command. A line breaks at LF, CRLF or a lone CR, with a CRLF split
across two reads counted as one break. The collected `stdout` and `stderr` are
not cut, and the call never fails over a long line, so with `collect: false`
the memory one stream holds is bounded by the 1 MiB line limit, not by the
child.[^capped-lines]

`ActionLogger.recording()` returns `{ layer, entries }`; `entries()` is a list
of `StepLogEntry` values (a phase, or a step with `name`, `outcome` of
`success`, `warning`, `failure` or `interrupted`, `summary`, `detail` and
nested `steps`), so a test asserts on the log's structure rather than its
rendered text. The step log itself writes nothing to the console, but a raw
`Console` write inside a recorded step is not detail and still prints, and
that includes the child's lines `command` and `Checkout` write through
`Console`; test those against the live layer with `TestConsole`.
`makeTest`, `layerTest` and `layerSilent` pass `group`, `phase`
and `step` bodies through and model neither nesting nor the step log.

## Anti-goals

- A failure hidden in a fold.
- A slow step that prints nothing past its window.
- A secret in a held or live line that was masked nowhere.
- Two concurrent steps whose live lines cannot be told apart.

[^step-log-source]: `packages/github-actions/src/internal/stepLog.ts` — the
    renderer, its frame state and the held, live and prefix rules.

[^action-logger-source]: `packages/github-actions/src/ActionLogger.ts` — `step`
    provides `Logger.CurrentLoggers` as a set holding only the step's logger.

[^command-tests]: `packages/github-actions/__test__/ActionLogger.command.test.ts`
    — the configured and zero drain, `collect: false`, the collection limit,
    `Effect.timeout` stopping the child, and a signal-ended child.

[^capped-lines]: `packages/github-actions/src/internal/cappedLines.ts` — the
    line splitter `ActionLogger.command` logs through and its continuation
    mark, over [`LineSplitter`](../modules/source.md#the-line-splitter) in
    `@effected/source`, whose tests pin the split and the cut;
    `packages/github-actions/__test__/cappedLines.test.ts` pins the mark.
