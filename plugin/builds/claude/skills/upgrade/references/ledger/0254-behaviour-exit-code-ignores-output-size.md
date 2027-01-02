---
id: "0254"
title: "commands: Run.exitCode and Run.succeeds no longer fail for a child that printed more than maxOutputBytes"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(^|[^A-Za-z0-9_])Run\\.(exitCode|succeeds)([^A-Za-z0-9_]|$)", "[{,][[:space:]]*(exitCode|succeeds)[^{}]*[}][[:space:]]*=[[:space:]]*Run([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- A child that exited 0 after printing more than `maxOutputBytes` (16 MiB a stream by default) made `Run.succeeds` answer `false` and `Run.exitCode` fail `CommandOutputError` of kind `"tooLarge"`. Now `succeeds` is `true` and `exitCode` is the code. Both read the output to its end and drop it.
- Remove a workaround: a raised `maxOutputBytes`, a `stdout: "ignore"` set only to dodge the cap, or a handler for `"tooLarge"` around `Run.exitCode`. The handler still compiles, because the declared error type is unchanged, and it never runs.
- **The cap no longer stops the child.** If you passed `maxOutputBytes` to either one to end a child that prints without limit, pass `timeout` instead. Without one, the run waits for the child's exit.
- A child that a signal ended and a child the run's `timeout` stopped fail as before when the output is under the cap. Over the cap they now fail `CommandFailedError` of kind `"signaled"` or `"timeout"`, where they failed `"tooLarge"`. On the `"signaled"` error the stream that passed the cap is `""`.
- `Run.collect`, `Run.collectTee`, `Run.text`, `Run.lines`, `Run.bytes`, `Run.json` and `Run.jsonLine` still fail `"tooLarge"`.
- No pattern finds a call through an alias (`const R = Run`, `import { Run as R }`) or a test whose scripted child prints past the cap and expects `false` or `"tooLarge"`. Search the tests for `tooLarge`.
- `@effected/commands` is the one entry point that holds `Run`.
