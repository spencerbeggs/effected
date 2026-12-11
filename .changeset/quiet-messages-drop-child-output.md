---
"@effected/git": minor
---

## Breaking Changes

### An error's `message` no longer carries what git printed

`GitCommandError`, `SigningFailedError` and `GitFixtureError` (from `@effected/git/testing`) keep git's output off their `message`. A message is what every log line, span exporter and report renders, and git's `stderr` can quote file names, remote addresses and file contents.

* `GitCommandError.message` names the redacted arguments, the working directory and the exit code, with the `access` reading when there is one. When git did not run, or its answer could not be used, it is the output-free `display` sentence. It never includes `stderr` or `detail`.
* An untrusted-mode refusal (a `GitCommandError` with `reason` set) now has the `display` sentence as its message. It used to be `detail`.
* `SigningFailedError.message` names the working directory and no longer includes git's `stderr`.
* `GitFixtureError.message` names the step and the directory. A `git-failed` step's `stderr` and a `trace-unreadable` step's decode failure are left out.
* Each of the three has a new `messageWithOutput()`: the `message` followed by the last 2000 characters of git's `stderr` (or of `detail` when `stderr` holds no text), which is the same shape `@effected/commands` errors render.

```ts
import { Effect } from "effect";

// Before: error.message carried git's stderr.
// After: ask for the output where you choose to write it.
const logged = effect.pipe(
  Effect.catchTag("GitCommandError", (error) => Effect.logError(error.messageWithOutput())),
);
```

**Migration:** a handler that read git's text from `error.message` must read `error.stderr` or `error.detail`, or call `error.messageWithOutput()`. A test that asserted on the old message text must assert on the new one or on `stderr`.

### The `Debug` transcript logs sizes, never text

The `Debug` log line `Git` writes for each invocation now states each non-empty stream as `<n bytes, m lines>` and never logs the text, including `git config`'s output, which was already withheld. Core writes a log line emitted inside a span to that span, so the text would have reached the trace the span's exit keeps it out of.

**Migration:** read git's output from the error or from the result of the call, not from the debug log.

## Features

* Every `Git` span (`effected.git.Git.*`, the `GitFixture` spans and the `LocalRemote` spans) now ends with a stand-in: a failing span sees a `GitCommandError` or `SigningFailedError` with `stderr` emptied and no `detail`, `keys` or `workTree`, and a `GitFixtureError` without its `stderr`, and a successful span ends with an empty token in place of the result. The caller still receives the whole value and the whole error.
* `Git.standIn(error)` is the stand-in itself, for a span of your own that encloses a `Git` call and must not end holding git's output. It returns any value that is not a `Git` error as it is.
