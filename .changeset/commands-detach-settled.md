---
"@effected/commands": minor
---

## Features

### `Run.detachSettled`

`Run.detachSettled(command, { settle })` starts a process, reports a failure that comes within the `settle` window, and otherwise leaves the child running. Use it where `Run.detach` is not enough because a child that starts and fails at once must be noticed, such as a helper that opens a browser.

It succeeds with `Option.some(pid)` for a child still running when the window passes, and `Option.none()` for one that already exited zero. It fails with a `CommandFailedError` when the process cannot start, exits non-zero or is ended by a signal. A standard stream the command leaves unset is ignored. The new types are `RunDetachSettledOptions` and `RunDetachSettledError`, and the span is `effected.commands.Run.detachSettled`.

```ts
import { Run } from "@effected/commands";
import { Effect, Redacted } from "effect";
import { ChildProcess } from "effect/process";

const open = (url: string) =>
  Run.detachSettled(ChildProcess.make("xdg-open", [Redacted.make(url)]), { settle: "3 seconds" }).pipe(
    Effect.catchTag("CommandFailedError", (error) => Effect.logWarning(`no browser was opened (${error.kind})`)),
  );
```

## Documentation

- `Run.detach` now states that its error's `cause` can hold the whole command line, and that the span ends with it. Pass a sensitive argument as a `Redacted`
