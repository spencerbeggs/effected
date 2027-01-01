# @effected/lsp

Language Server Protocol base-protocol framing as pure functions, a stdio
launcher (`LspStdio`) that keeps stdout the wire and exits with the
specification's code, plus a `./testing` subpath whose `LspProbe` proves a
Language Server bin boots and whose `LspProcess` drives one frame by frame —
the LSP twins of `@effected/mcp-kit`'s `McpStdio`, `McpProbe` and `McpProcess`.
Not an LSP server framework: the message loop and every handler stay with
whatever the consumer serves the protocol with (okfit's `okfit-lsp` runs
`vscode-languageserver` behind its own Effect transport).

**Design doc:** `@./okf/modules/lsp.md` — Load when: changing the public
surface, the framing rules, or the probe's lifecycle sequence.
`okf/modules/lsp.md` stays `status: draft` until the user verifies it.

## No platform imports in `src/`

The main entry does no IO of its own: `LspStdio` returns an Effect for the
caller's `runMain` and a `Runtime.Teardown`, and takes the process as a
structural `LspStdio.ExitHost` parameter rather than reading it. `./testing` does
IO only through core's `ChildProcessSpawner`, required in `R`. `effect` is
the only peer, and `@effected/telemetry` (pure: the span veil and `ErrorType.fromCause`)
the only dependency. `src/` never reads `process`, never imports `node:`,
an `@effect/platform*` package or any other `@effected/*` package, and never
writes to stdout or the console — pinned by `__test__/boundary.test.ts`
over `SourceBoundary.scan` (`@effected/workspaces` is a devDependency for
that test alone).

**Nothing in the kit may depend on this package except an application.**
It is a front-end sibling of `@effected/mcp-kit` and `@effected/cli-kit`: no edge
between any two of them, and no library takes one. It does not depend on
`@effected/kit` and builds no process guard; the transport-neutral
guard is `@effected/kit`'s business.

## Exports

Each module is a namespace on the root and a subpath (`@effected/lsp/LspFrame`),
under the package's `"./*"` key. A class or type named after its module is
reached through it, as `LspPositionIndex.LspPositionIndex`.

| Module | Members |
| --- | --- |
| `LspEdit` | `replacement`, `makeWorkspaceEdit`; `Options`, `Range`, `TextEdit`, `TextDocumentEdit`, `WorkspaceEdit` |
| `LspFrame` | `encode`, `decodeResult`, `decode`, `decodeAllResult`, `decodeAll`, `decodeStream`; `Decoded`, `ErrorCode`, `LspFrameError` |
| `LspMessage` | `LspMessage`, a type; the module has no runtime export |
| `LspPositionIndex` | `make`; `LspPositionIndex` (`text`, `encoding`, `lineCount`, `positionAt`, `offsetAt`), `Encoding`, `Position` |
| `LspStdio` | `exitCode`, `launch`, `makeTeardown`; `SessionEnd`, `ExitHost` |
| `LspTrace` | `request`, `notification`: one span per message for the consumer's dispatcher to run each handler under; the kit still owns no loop |
| `LspUri` | `toPath`, `fromPath`; `Options`, `Platform` |
| `LspWatchedFiles` | `registrationResult`; `Capabilities`, `FileWatcher`, `RelativePattern`, `Registration`, `LspWatchedFilesUnsupportedError` |

`@effected/lsp/testing` (`src/testing.ts`) lists the modules of `src/testing/`,
which have no subpath:

| Module | Members |
| --- | --- |
| `LspProbe` | `initialize`; `Options` (which extends `LspProcess.HandshakeOptions`), `Result` |
| `LspProcess` | `spawn`; `LspProcess` (`send`, `sendRaw`, `nextMessage`, `readUntilResponse`, `closeStdin`, `exitCode`, `stderrSoFar`, `stderrUntil`, `stderrFinal`, `stdoutSoFar`, `stdoutFinal`, `assertOnlyFrames`, `handshake`, `connected`, `pid`, `kill`), `HandshakeOptions` (its `workspaceFolders` is omitted from `initialize` unless given, so `null` and absent stay apart), `StderrUntilOptions`, `WorkspaceFolder` |
| `LspTestError` | `LspTestError`, declared in `src/internal/lspTestError.ts` because the internals construct it |

`connected` turns true when a reader reads a successful response to an
`initialize` that `send` (or `handshake`) sent: `send` records each
`initialize` id, so a hand-sent one counts too; `LspProbe` builds its request
with the same `initializeRequest`. The testing entry re-exports no type of a
main module, so a consumer takes `LspMessage` from its own subpath. No subpath
names `LspTestError`, so a consumer that emits declarations annotates an export
whose type holds it; `built-package.int.test.ts` compiles both forms.

These strings are read at run time and never change with a rename: the five
span names, the `LspUri.fromPath:` and `LspPositionIndex:` prefixes of the
messages, and the identifiers `LspFrameError`, `LspTestError` and `LspWatchedFilesUnsupportedError`.

## Load-bearing decisions

- **`Content-Length` counts UTF-8 bytes.** `encode` measures the encoded
  body; a `body.length` header is wrong by one per extra byte of every
  multi-byte character. The property tests generate multi-byte bodies so a
  char-counting mutant fails.
- **The decoder is incremental and pure.** `decodeResult(bytes, offset)`
  returns complete frames plus the copied bytes of an incomplete tail;
  `decodeStream` threads `rest` and the stream offset across chunks and
  fails `Truncated` when the stream ends inside a frame (an identity-compared
  end marker is appended internally). A header past 8 KiB without its
  terminator fails `HeaderTooLarge` rather than buffering without bound.
  The header scan is bounded per frame, so a chunked stream never rescans
  more than the cap.
- **`LspStdio.launch` reports a failure itself, on stderr.** `runMain`'s
  own report runs via `Effect.tapCause` outside every `Effect.provide` the
  program applies, so a `LogToStderr` provided inside never reaches it and
  a layer that fails to build prints onto the wire. `launch` catches the
  cause inside its own `LogToStderr` provision, logs it, and fails with the
  internal `LaunchFailedError`, marked `Runtime.errorReported = false` and
  carrying the original `Runtime.errorExitCode` — the `McpStdio.launch`
  shape. `disableErrorReporting` on `runMain` would also work, but only if
  every consumer remembers it; the marker travels with the failure.
- **The shutdown/exit state lives in the server's message loop.** The kit
  owns no loop, so it cannot see `shutdown` or `exit`: the program returns
  an `LspStdio.SessionEnd` (`reason`, `shutdownReceived`) and `LspStdio.exitCode`
  applies the specification's rule (1 only for `exit` without `shutdown`;
  a stdin close is 0). okfit's `ListenOutcome` already has this shape.
- **`LspStdio.makeTeardown(host)` always ends the process through the host.**
  `runMain` leaves a code-0 exit to the event loop draining, and any handle
  the server does not own stops it draining: `vscode-languageserver`'s
  `--clientProcessId` liveness interval, or a raw `process.stdin` listener,
  sat after a clean `shutdown`+`exit` until the client closed the pipe,
  which an editor never does first. `NodeStdio`'s stdin is not such a
  handle: it pauses `process.stdin` once its last reader stops, so a server
  holding nothing else drains (probed both ways; pinned by a test). There
  is deliberately no drain-only teardown; `LspStdio.test.ts` pins the hang
  with a no-op host plus a held interval as the control.
- **One stdout reader.** `LspProbe` runs on `spawnParts` from
  `src/testing/internal/process.ts`, as `LspProcess.spawn` does, with a `settle` option that waits for the
  exit code (into `StreamEnded`'s message) and the whole stderr (onto its
  `stderr` field) — safe only under the probe's outer timeout.
- **No `LspTestError` message carries what the server wrote.** Stderr
  goes on `stderr`, a frame excerpt or a non-JSON-RPC body on `stdout`, and
  `messageWithOutput()` renders the tail on request. The
  `effected.lsp.LspProbe.initialize` span is veiled with
  `SpanVeil.veil` from `@effected/telemetry`; `LspProbe.leak.test.ts`
  proves no span exit holds the server's output. `LspProcess`'s raw capture sits before the decoder, so
  `assertOnlyFrames` checks every byte even after a frame error stopped
  decoding; it is `LspFrame.decodeAllResult` over the capture.
- **The probe sends `initialized`** (the specification requires it before
  any other request, `shutdown` included) unless `initialize` answered with
  an error, and the sequence still ends `shutdown`, `exit`.
- **Stdin stays open after `exit`.** The server must terminate itself on
  `exit`; a probe that closed stdin would pass a server that only stops at
  EOF, which hangs in an editor. Such a server fails `TimedOut`.
- **Server requests are recorded in `messages`, never answered.**
- **Never hangs.** Every wait reads a queue the stdout reader ends or
  fails; the exchange sits under one timeout (default 30 seconds) whose
  failure names the pending step and the stderr so far; the probe's scope
  kills the child. The timeout reads `Clock`: test the probe under
  `it.live`, never `it.effect`.
- **`LspUri` is pure and takes the platform as a parameter.** No `node:url`,
  no `process.platform`; `toPath` answers `Option.none()` rather than
  throwing, dot segments never climb above a root, drive or share, and the
  drive letter is lowercase both ways. `node:url` appears only in
  `__test__/LspUri.test.ts`, as the differential oracle. The rulings are in
  `okf/modules/lsp.md` ("`file:` URIs and paths").
- **`LspEdit` never splits a surrogate pair or a `\r\n`**, settles the
  prefix before scanning the suffix, takes the position encoding as a
  parameter, and answers `Option.none()` for identical texts. Rulings in
  `okf/modules/lsp.md` ("Text edits").
- **`LspPositionIndex` is the one offset↔position converter**; `LspEdit`
  uses it. Prebuilt, `O(log n)` per lookup in every encoding (checkpoints
  every 64 units, pinned by `LspPositionIndex.hostile.test.ts`), clamps as
  the specification prescribes (no `Option`), never answers inside a `\r\n`
  or a code point. No one-shot function duplicates the instance methods.
  Rulings in `okf/modules/lsp.md` ("Positions").
- **`LspWatchedFiles` refuses a registration whole** and never rewrites a
  relative pattern as a string glob; it builds requests and sends nothing.
  Rulings in `okf/modules/lsp.md` ("Watched files").
- **`src/` is erasable TypeScript only.** `fixtures/lsp-main.ts` runs it
  under Node's strip-only mode: no parameter properties, enums or
  `namespace` blocks, or every `LspStdio` real-process test dies at load.
- **`LspProcess`'s constructor is private**, and `spawn` reaches it through a
  module-local `let` that a `static {}` block assigns. `LspPositionIndex`'s is
  public, because `make` is a function beside the class.
- **The `./testing` split mirrors `@effected/mcp-kit`.** `entrypoints.test.ts`
  pins that nothing reachable from `.` imports the probe, with positive
  controls.

## Test and build

Tests live in `__test__/`, use `@effect/vitest`, assert with `assert.*` —
never `expect`. `__test__/fixtures/fake-lsp.mjs` is a hand-written stand-in
server, and `__test__/fixtures/lsp-main.ts` a hand-written `main.ts` over
`LspStdio`, run unbuilt through `ts-resolve.mjs`; the README states what
each flag pins.

```bash
pnpm vitest run --project @effected/lsp   # from the repo root
pnpm build --filter @effected/lsp   # from the repo root
```
