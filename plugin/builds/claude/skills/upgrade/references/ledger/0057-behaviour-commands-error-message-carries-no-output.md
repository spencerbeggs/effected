---
id: "0057"
title: "commands: CommandFailedError and CommandOutputError messages and every Run, RunOnce.run and ToolDiscovery.resolve span no longer carry the child's output; messageWithOutput renders it on request"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.27.0"
detect: ["CommandFailedError", "CommandOutputError", "Run\\.(collect|collectTee|text|lines|json|jsonLine|bytes|exitCode)\\(", "withTracerEnabled\\(false\\)", "OutputVeil\\.veil\\(", "OutputVeil\\.commandStandIn\\(", "ErrorText\\.(describe|of)\\(", "Fmt\\.(describe|errorText)\\(", "Cause\\.squash", "[(,][[:space:]]*[A-Za-z_]+\\??[[:space:]]*:[[:space:]]*\\{[[:space:]]*(readonly[[:space:]]+)?message\\??[[:space:]]*:[[:space:]]*string"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-children-stop-on-time"]
---

`CommandFailedError.message` and `CommandOutputError.message` in `@effected/commands` name the command (its arguments redacted), the kind, and the exit code or signal, and nothing the child wrote. Both used to end with the last 2000 characters of captured stderr (`CommandFailedError` fell back to stdout). Every `Run` member is a span and a span ends with the run's exit, so a failing child's output reached the span an exporter records before any caller could catch the error. Nothing in the types moves; only a run or a test that reads the text finds it.

The captured streams are still on the error's `stdout` and `stderr` fields, redacted as before, and a failure's `cause` is unchanged: for `"notJson"` and `"schema"` it is the parse or decode failure, whose own text can quote the line that failed.

**What a span receives.** A tracer may inspect or serialize the exit a span ends with, not only render its message, so the kit now keeps the output out of the exit itself. The span of every `Run` member (`collect`, `collectTee`, `bytes`, `text`, `lines`, `json`, `jsonLine`, `exitCode`, `succeeds`, `detach`), `RunOnce.run`'s and `ToolDiscovery.resolve`'s ends with a stand-in: an empty token in place of the success value, and on failure an error of the same `_tag`, `kind` and message (for `ToolDiscovery.resolve`, a `ToolVersionMismatchError` whose versions read `***`) that carries no `stdout` or `stderr` and, for a `"notJson"` or `"schema"` failure, no `cause`. The span still covers the whole run and still ends as a failure. The caller receives the real value and the whole error. `Run.stream` opens no span.

**When a finalizer dies beside the run's failure.** Core then elects the failure to a defect. The run still classifies it: the caller's cause holds the `CommandFailedError` or `CommandOutputError` it would have failed with, as a defect, beside the finalizer's own defect, and no `catch` or `catchTag` recovers it (core never recovers a failure beside a defect). The kit's veils map every failure and defect of the cause, so no kit span receives the output on that path either. A caller that logs or records defects receives the real error there, output included: map the cause through `OutputVeil.commandStandInCause` first.

**When an interruption of the caller is pending as well.** Core runs no recovery handler of an interruptible region then: it drops the `Fail` reasons, keeps the `Die` reasons and adds the interruption. `Run` and `OutputVeil.veil` map where an interruption cannot skip them, so the span ends with `Die(stand-in), Die(finalizer defect), Interrupt`; the swap back outside the span is skipped, so the caller receives the same stand-ins, without the output. With no dying finalizer, the span ends with `Fail(stand-in), Interrupt` and the caller with the interruption alone.

Check each match:

- **Code that matches on or displays the output through `message`** (a `includes`, a regex, a log line, a summary built from `error.message`, `Cause.pretty` over a failed run) reads `error.stderr` or `error.stdout` instead, or calls `error.messageWithOutput()`, which renders the `message` followed by the last 2000 characters of captured stderr (`CommandFailedError` uses stdout when stderr holds no text, `CommandOutputError` stderr only). Put that line in your own log, never in a span or in an error message a span records.
- **Code that reads `message` off whatever a run failed with, without naming a command error class.** A mapper typed against a structural `{ message: string }`, a `Cause.squash(cause)` followed by `.message`, and `ErrorText.describe`, `ErrorText.of`, `Fmt.describe` or `Fmt.errorText` at a CLI, MCP or LSP edge all read `message`, which now holds no output. Where the edge needs the child's text, call `messageWithOutput()` on a value that offers it. Follow each hit to see whether a `CommandFailedError` or `CommandOutputError` reaches it.
- **A test asserting that `message` contains what a scripted child wrote** asserts on `stderr` or `stdout`, or on `messageWithOutput()`.
- **A `"timeout"` error carries no output at all**, in its fields or its message. Collect what you need with a streaming call.
- **A run that only branches on `kind`** is unaffected.
- **A guard that turned tracing off around a `Run` call to keep the output out of a span** (`Effect.withTracerEnabled(false)` around `Run.collect`, say) can be removed: no `effected.commands.*` span holds the output now, and the kit's own spans return to the trace. Keep a guard for your own spans, which are yours once you hold the output.
- **An `OutputVeil.veil(standIn)` of your own** applies `standIn` to every failure and every defect. A command error elected to a defect skips your `mapError` and reaches your span on its own, so a `standIn` that returns a value it does not own unchanged hands it the output: end it with `OutputVeil.commandStandIn(error)` instead of `error`.
- **A `catchCause` of your own that swaps each command error for `OutputVeil.commandStandIn` of it** (around a call, before a log line) becomes `OutputVeil.commandStandInCause(cause)`. It is skipped under a pending interruption like any recovery handler; a mapping that must run goes in `OutputVeil.catchCauseAlways`, which replaces the cause. `Effect.onExit` and `Effect.onError` run too but cannot replace it, so they suit a log line only.
- **An exporter or a test that read `stdout` or `stderr` from a `Run` span's exit, or the success value from it,** no longer gets them: read the caller's own result and error instead. An `Effect.fn` of your own that returns the output hands it to its own span.

Check each shape against the installed `.d.ts`.
