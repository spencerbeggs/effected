---
id: "0101"
title: "commands: Run.stream fails at its end on a non-zero or signalled exit, fails tooLarge on a line past maxLineBytes, and declares RunStreamError"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.28.0"
detect: ["Run\\.stream\\(", "RunSpawnError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["brisk-streams-fail-loudly"]
closes: ["#1677"]
---

`Run.stream` in `@effected/commands` now reads its child's exit. A stream used to end quietly however the child ended. Now, after the last line, a zero exit ends it, a non-zero exit fails it with `CommandFailedError` of kind `"nonZero"` (with `exitCode`), and a signal the run did not send fails it with kind `"signaled"` (with `signal`). The compiler does not find this: a stream whose consumer ignored a failing child compiles as before and now fails at its end. Visit every `Run.stream(` call:

- **The child may legitimately exit non-zero** (a watcher stopped by its own exit code, a linter that reports through its exit, a `grep` that matched nothing). Recover the exit on the stream, after the lines: `Stream.catchIf((error) => error._tag === "CommandFailedError" && error.kind === "nonZero", () => Stream.empty)`. There is no option to switch the check off, as there is none on `Run.text`. If the whole output fits in memory, `Run.collect` answers a non-zero exit as a result.
- **A failed exit should fail the caller.** Nothing to do. The error carries no `stdout` or `stderr`, because the lines already reached you. For stderr in the report, pass `includeStderr: true` and keep what you need from the lines, or use a collecting member.
- **A handler that matched `kind` on the stream's error.** The stream's error is now `RunStreamError`: `CommandFailedError` kinds `"nonZero"`, `"spawn"`, `"signaled"` and `"timeout"` (only with a `timeout`), and `CommandOutputError` kind `"tooLarge"`. It used to be `RunSpawnError`, which is now `Run.detach`'s alone. A function typed `(error: RunSpawnError) => ...` that handles the stream's failure stops compiling. Retype it as `RunStreamError` and give it an arm for each kind.

Every line is now bounded too. A line longer than `maxLineBytes` (default `DEFAULT_MAX_OUTPUT_BYTES`, 16 MiB, counted in bytes before decoding) fails the stream with `CommandOutputError` of kind `"tooLarge"`. The lines before it are emitted first, the long line is not truncated, and the child is stopped. A child that writes megabyte lines on purpose (a minified bundle, a base64 payload) needs `maxLineBytes` raised.

The second argument is now `RunStreamOptions`: `includeStderr` as before, plus `timeout`, `killGrace` and `redact` with their `RunOptions` meanings (`redact` also scrubs each emitted line), plus `maxLineBytes`. A consumer that stops reading early now has the child stopped and its exit waited for, under `killGrace` when one applies. Check each shape against the installed `.d.ts`.
