---
id: "0063"
title: "commands: type a mapping function against a Run member's failure, log the output with messageWithOutput, map a cause to its stand-ins with OutputVeil.commandStandInCause, map it where an interruption cannot skip the handler with OutputVeil.catchCauseAlways, and bound a child's stdout with Run.collect"
kind: adopt
shows: none
applies:
  "@effected/commands": ">=0.27.0"
detect: ["CommandFailedError \\| CommandOutputError", "\\.stderr\\??\\.(slice|trim)\\(", "Cause\\.fromReasons\\(", "uninterruptibleMask\\(\\([A-Za-z_]+\\) => Effect\\.catchCause\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-children-stop-on-time"]
---

`@effected/commands` exports the types and a method that replace code an application writes by hand. Nothing breaks if you adopt none of them.

- **`RunCollectError`, `RunTextError`, `RunJsonError`, `RunJsonLineError` and `RunSpawnError`** name each `Run` member's declared failure (`collect`, `collectTee` and `exitCode`; `text`, `lines` and `bytes`; `json`; `jsonLine`; `stream` and `detach`). Where a function that maps a run's failure is typed `CommandFailedError | CommandOutputError`, type it against the member it serves, so its `switch` on `kind` needs an arm for each kind the member raises and no more, and ends `error satisfies never`. `CommandFailedErrorOf<K>` and `CommandOutputErrorOf<K>` name an error narrowed to the kinds in `K` for a helper shared by two members.
- **`error.messageWithOutput()`**, on both error classes, renders the `message` followed by the last 2000 characters of captured stderr (`CommandFailedError` falls back to stdout when stderr holds no text). Where code builds that line itself from `error.stderr` (a trim, a slice, a truncation marker), call it for your own log. Keep it out of spans and out of error messages a span records.
- **`OutputVeil.commandStandInCause(cause)`** maps every `Fail` error and `Die` defect of a cause through `OutputVeil.commandStandIn`, keeping each reason's kind and annotations and passing interruptions. Where code rebuilds a cause by hand with `Cause.fromReasons` over its `reasons` to swap each command error for its stand-in (before a log line, a defect record, a span `OutputVeil` does not cover), call it instead. A command error can arrive as a defect that carries its captured streams, so a caller that logs defects needs it.
- **`OutputVeil.catchCauseAlways(f)`** is `Effect.catchCause` with the handler in an uninterruptible region: it runs even when an interruption of the fiber is pending, where core skips a plain `catchCause`, and what it returns replaces the cause. Where code writes `Effect.uninterruptibleMask((restore) => Effect.catchCause(restore(effect), f))` by hand to map a cause through `OutputVeil.commandStandInCause`, pipe `OutputVeil.catchCauseAlways(f)` instead. Where the mapping sits in an `Effect.onExit` or `Effect.onError`, move it: those observe a cause and leave the real error in it.
- **A bounded read of one stream.** Where code reads a child's output and limits it, the recipe on `Run.collect`: `ChildProcess.make(file, args, { stdin: "ignore", stderr: "ignore" })` with `maxOutputBytes`, an explicit `timeout` and an explicit `killGrace`. A stream the command sends elsewhere is never captured or counted, so only stdout is bounded, the run fails `CommandOutputError` of kind `"tooLarge"` the moment the extra byte arrives, and `killGrace` sends `SIGKILL` to a child that ignores `SIGTERM`, in an interruption from outside the run too.

Check each shape against the installed `.d.ts`.
