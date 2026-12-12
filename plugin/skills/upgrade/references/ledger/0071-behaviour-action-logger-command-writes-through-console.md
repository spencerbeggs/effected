---
id: "0071"
title: "github-actions: ActionLogger.command writes the child's lines through Console, so they are no longer span events or log records, and print nothing when no logger is installed"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["ActionLogger\\.command\\(", "\\.command\\(ChildProcess\\."]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-installers-drop-tool-output"]
closes: [1678]
---

`ActionLogger.command` in `@effected/github-actions` used to log each line the child wrote with `Effect.logInfo`. It now writes them through `Console`, neutralized so a line cannot be read as a workflow command. The `$ <display>` and `exit <code>` lines are the kit's own and are still logged at `Info`.

- **Inside an `ActionLogger.step`** the lines are the step's detail, as the log lines were.
- **Outside a step** they print to stdout, the runner's log.
- **They are no longer events of the span the call runs in**, and no other installed logger (an OTLP log exporter, a file logger, a capturing test logger) receives them.
- **They show when an `Info` line would.** At a minimum level above `Info`, or under `Logger.layer([])` with no logger installed, they are not written at all.

Check each match:

- **A test that captured the child's lines through a logger** (a `Logger.make` capture, the span's events) reads them from `TestConsole.logLines`, or from the result's collected `stdout` and `stderr`.
- **A program that silences its loggers with `Logger.layer([])`** and still expected the child's output in the runner's log no longer gets it: install a logger, or print the collected output yourself.
- **A pipeline that shipped the child's lines to OTLP as log records** no longer receives them, by design.

Check each shape against the installed `.d.ts`.
