---
id: "0053"
title: "cli-kit, github-actions: the kit's loggers print a log entry's cause"
kind: breaking
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.45.0"
  "@effected/github-actions": ">=0.47.0"
detect: ["CliLogger[.](layer|make)[(]|CliLoggerOptions", "ActionLogger[.]", "[Ll]og(Trace|Debug|Info|Warning|Error|Fatal)?[(].*[Cc]ause"]
exclude: ["*.md"]
closes: ["#1838"]
changesets: ["cli-kit-logger-cause", "github-actions-logger-cause"]
---

- `CliLogger` from `@effected/cli-kit` and `ActionLogger` from `@effected/github-actions` now print a log entry's cause after its message, as `message: reason`. Both used to drop it. The reason is the error's text with no stack trace; an empty or interrupt-only cause adds nothing.
- No compiler error marks this. Find every test that asserts an exact output line for an entry logged with a cause (`Effect.logWarning("text", Cause.fail(error))`) and add the reason.
- Find every log call that puts the error's text in the message and also passes the cause: the text now prints twice. Keep the message a fixed string and pass the failure as `Cause.fail(error)`. A bare error passed as a second argument is not a cause and lands in the message: wrap it.
- A `CliLogger` with a custom `render` whose lines a program parses needs `cause: false`. `ActionLogger` has no such option.
- The third pattern finds a cause on the same line as the log call only. Read multi-line log calls too.
