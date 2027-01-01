---
id: "0257"
title: "commands: the internal DeadlineExceeded error is DeadlineExceededError, _tag and name included"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(^|[^A-Za-z0-9_])DeadlineExceeded([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `Run` raises this error inside itself when the run's `timeout` stops the child, and turns it into `CommandFailedError` of kind `"timeout"` before you receive it. Its `_tag`, `name` and class name were `DeadlineExceeded` and are `DeadlineExceededError`. Its message text is unchanged.
- Code that reads `CommandFailedError` needs no change: `kind`, `exitCode`, `signal` and `escalated` are as before.
- Change a comparison with the old string, such as a test that no internal error escapes `Run`, or a log or trace query. The compiler reports none of them. A check that the old name is absent passes for the wrong reason until it names the new one.
- Other libraries use this name too, gRPC's status among them. Leave a hit that is not about `@effected/commands`.
- `@effected/commands` is the one package that raises it, and the class is not exported.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
