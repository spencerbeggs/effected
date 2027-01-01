---
id: "0256"
title: "commands: the internal ChildSignaled error is ChildSignaledError, _tag and name included"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(^|[^A-Za-z0-9_])ChildSignaled([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `Run` raises this error inside itself for a child that a signal ended, and turns it into `CommandFailedError` of kind `"signaled"` before you receive it. Its `_tag`, `name` and class name were `ChildSignaled` and are `ChildSignaledError`. Its message text is unchanged.
- Code that reads `CommandFailedError` needs no change: `kind`, `signal`, `stdout` and `stderr` are as before.
- Change a comparison with the old string, such as a test that no internal error escapes `Run`, or a log or trace query. The compiler reports none of them. A check that the old name is absent passes for the wrong reason until it names the new one.
- `@effected/commands` is the one package that raises it, and the class is not exported.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
