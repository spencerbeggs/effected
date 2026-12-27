---
"@effected/cli-kit": minor
---

## Breaking Changes

- `CliLogger` now prints a log entry's cause after its message, as `message: reason`, on the stream the message already goes to. It used to drop the cause, so a warning logged with its failure in the cause slot showed no reason. The reason is the error's text with no stack trace; an empty or interrupt-only cause adds nothing, and an entry with no message prints the reason alone
- A test that asserts an exact stderr line for an entry logged with a cause must add the reason. A call that repeats the error's text in the message now prints it twice: drop it from the message. A custom `render` whose lines a program parses needs `cause: false`

## Features

- `CliLoggerOptions.cause` (default `true`) turns the reason off, and passes through `CliLog`'s `logger` options
