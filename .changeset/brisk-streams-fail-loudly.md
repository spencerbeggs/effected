---
"@effected/commands": minor
---

## Breaking Changes

### `Run.stream` fails on a failed exit and bounds every line

`Run.stream` now reads its child's exit. A stream used to end quietly however the child ended. After the last line, a zero exit ends it, a non-zero exit fails it with `CommandFailedError` of kind `"nonZero"` (carrying `exitCode`), and a signal the run did not send fails it with kind `"signaled"` (carrying `signal`). The compiler does not find this: a stream whose consumer ignored a failing child compiles as before and now fails at its end.

The stream's error type is now `RunStreamError`, a new export: `CommandFailedError` kinds `"nonZero"`, `"spawn"`, `"signaled"` and `"timeout"`, and `CommandOutputError` kind `"tooLarge"`. It used to be `RunSpawnError`, which is now `Run.detach`'s alone, so a function typed `(error: RunSpawnError) => ...` that handles the stream's failure stops compiling.

**Migration:** visit every `Run.stream(` call.

- A child that may legitimately exit non-zero (a linter that reports through its exit, a `grep` that matched nothing) recovers the exit on the stream, after the lines:

```ts
stream.pipe(
  Stream.catchIf(
    (error) => error._tag === "CommandFailedError" && error.kind === "nonZero",
    () => Stream.empty,
  ),
)
```

- A failed exit that should fail the caller needs nothing. The error carries no `stdout` or `stderr`, because the lines already reached you; pass `includeStderr: true` and keep what you need from the lines.
- A handler typed with `RunSpawnError` is retyped as `RunStreamError`, with an arm for each kind.

Every line is bounded too. A line longer than `maxLineBytes` (default 16 MiB, counted in bytes before decoding) fails the stream with `CommandOutputError` of kind `"tooLarge"`: the lines before it are emitted first, the long line is not truncated, and the child is stopped. A child that writes megabyte lines on purpose, such as a minified bundle, needs `maxLineBytes` raised.

## Features

* `RunStreamOptions` is the new type of `Run.stream`'s second argument: `includeStderr` as before, plus `timeout`, `killGrace` and `redact` with their `RunOptions` meanings (`redact` also scrubs each emitted line), plus `maxLineBytes`
* A consumer that stops reading early now has the child stopped and its exit waited for, under `killGrace` when one applies, so an abandoned stream leaves no child behind
* `ScriptedSpawner` scripts a stream as a list of chunks, each emitted separately, and a `{ data, delay }` chunk arrives once its delay passes on the Effect `Clock`, so `TestClock` drives it; the chunk type is the new `ScriptChunk` export

## Bug Fixes

* `ScriptedSpawner`'s `kill` of a child that has already ended now fails with a `PlatformError` and records no signal in `SpawnRecord.kills`, as the Node backend's `kill` does; `kills` lists only signals a running child received
