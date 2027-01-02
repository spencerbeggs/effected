---
id: "0255"
title: "commands: the cause of a tooLarge CommandOutputError is an OutputTooLargeError, where its _tag and name were OutputTooLarge"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(^|[^A-Za-z0-9_])OutputTooLarge([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- When captured output passes `maxOutputBytes`, or a streamed line passes `maxLineBytes`, `Run` fails `CommandOutputError` of kind `"tooLarge"`. Its `cause` is an internal error that holds the limit. That error's `_tag`, `name` and class name were `OutputTooLarge` and are `OutputTooLargeError`. Its fields and message text are unchanged.
- `cause` is typed `unknown`, so the compiler reports no comparison with the old string. Change `"OutputTooLarge"` to `"OutputTooLargeError"` in a test on `error.cause`, and in a snapshot or an encoded error, where it is the `name` of `cause`.
- Better: test `error.kind === "tooLarge"` on the `CommandOutputError`, which has not changed.
- A rendered cause names it too, so a saved log or trace query for `OutputTooLarge` needs the new name.
- The class is not exported. You can hold the value through anything that carries a `CommandOutputError`: `@effected/commands` itself, or the `cause` of another `@effected` package's error, such as one of `@effected/npm`'s.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
