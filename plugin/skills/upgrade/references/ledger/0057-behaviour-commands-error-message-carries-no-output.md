---
id: "0057"
title: "commands: CommandFailedError and CommandOutputError messages no longer carry the child's output; messageWithOutput renders it on request"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.27.0"
detect: ["CommandFailedError", "CommandOutputError", "Run\\.(collect|collectTee|text|lines|json|jsonLine|bytes|exitCode)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-children-stop-on-time"]
---

`CommandFailedError.message` and `CommandOutputError.message` in `@effected/commands` name the command (its arguments redacted), the kind, and the exit code or signal, and nothing the child wrote. Both used to end with the last 2000 characters of captured stderr (`CommandFailedError` fell back to stdout). Every `Run` member is a span and a span ends with the run's exit, so a failing child's output reached the span an exporter records before any caller could catch the error. Nothing in the types moves; only a run or a test that reads the text finds it.

The captured streams are still on the error's `stdout` and `stderr` fields, redacted as before, and a failure's `cause` is unchanged: for `"notJson"` and `"schema"` it is the parse or decode failure, whose own text can quote the line that failed.

Check each match:

- **Code that matches on or displays the output through `message`** (a `includes`, a regex, a log line, a summary built from `error.message`, `Cause.pretty` over a failed run) reads `error.stderr` or `error.stdout` instead, or calls `error.messageWithOutput()`, which renders the `message` followed by the last 2000 characters of captured stderr (`CommandFailedError` uses stdout when stderr holds no text, `CommandOutputError` stderr only). Put that line in your own log, never in a span or in an error message a span records.
- **A test asserting that `message` contains what a scripted child wrote** asserts on `stderr` or `stdout`, or on `messageWithOutput()`.
- **A `"timeout"` error carries no output at all**, in its fields or its message. Collect what you need with a streaming call.
- **A run that only branches on `kind`** is unaffected.

Check each shape against the installed `.d.ts`.
