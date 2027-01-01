---
type: Module
title: "@effected/lsp"
description: Language Server Protocol base-protocol framing as pure functions (Content-Length encode, an incremental byte decoder and a Stream transform), an LspStdio launcher that keeps stdout the wire and exits with the specification's code, LspUri, LspPositionIndex (offset to position and back, in any position encoding) LspEdit (the minimal TextEdit between two texts) and LspTrace (one span per request or notification, for the consumer's dispatcher to run each handler under), plus a ./testing subpath whose LspProbe proves a Language Server bin boots and whose LspProcess drives one frame by frame — the LSP twins of McpStdio, McpProbe and McpProcess.
status: draft
x-okfit-kind: package
resource: ../../packages/lsp
x-okfit-layer: boundary
tags: [architecture, bundle]
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T05:00:34Z
x-okfit-integrity:
  generated:
    body: f26d8a3fa3c48aa9
---

# @effected/lsp

`@effected/lsp` exists because a consumer ships a Language Server bin and
has no kit tool to prove it boots after a packed install. okfit's
`okfit-lsp` is a `vscode-languageserver` server over stdio — not an
Effect program — and its packed-install test hand-rolls the
Content-Length frames for `initialize` / `initialized` / `shutdown` /
`exit` and then string-matches the collected stdout (okfit carrier-friction
request, item 7). The MCP half of the same test is one call,
`McpProbe.initialize`; this package gives the LSP half the same shape.

It is **not** an LSP server framework. Serving the protocol stays with
whatever the consumer serves it with; the kit owns the wire framing, the
stdio launch around a server the consumer wrote, the minimal text edits
a server sends (`LspEdit`), the per-message span a dispatcher runs each
handler under (`LspTrace`), and the test clients. The kit owns no message
loop, so it opens no span per message itself: the consumer's dispatcher
wraps each handler's effect, once per message, in `LspTrace.request` or
`LspTrace.notification`.
The launcher and `LspProcess` came from okfit's first adoption round
(carrier-friction findings, round 1): its `main.ts` hand-wrote the
stdout-trap workaround, the exit-code mapping and an explicit process
exit, and its e2e suite hand-wrote a Content-Length client with a frame
hygiene check.

## Dependency posture

The main entry does no IO
of its own: `LspFrame` is pure, and `LspStdio` returns an Effect for the
caller's `runMain` and a `Runtime.Teardown`, taking the process as a
structural `LspStdio.ExitHost` parameter rather than reading it; `./testing` does IO only through core's
`ChildProcessSpawner`, required in `R`. `effect` is the only peer, and the one dependency is
[`@effected/telemetry`](telemetry.md) (pure, on `effect` alone), for the span veil
and `error.type`: no other `@effected/*` edge, no `node:` import and no
`process` read in `src/`, pinned by `__test__/boundary.test.ts` over
`SourceBoundary.scan` (`@effected/workspaces/testing` is a
devDependency for that test alone).

**Nothing in the kit may depend on this package except an application.**
It is a front-end sibling of [`@effected/mcp-kit`](mcp-kit.md) and
[`@effected/cli-kit`](cli-kit.md): no edge between any two of them, and no
library takes an edge on any of them. It does **not** depend on
`@effected/kit`, and it builds no process guard — the
transport-neutral guard belongs to `@effected/kit`'s `./guard`, built
separately.

## Public surface

One module per name, each a namespace on the index and a subpath. A class or type
named after its module is reached through it (`LspPositionIndex.LspPositionIndex`),
and everything else is an export beside it. The modules behind `./testing` live in
`src/testing/` and have no subpath. `LspTestError` is declared in
`src/internal/lspTestError.ts`, because the internals that frame and spawn construct
it, and its module re-exports it by name. The stdout reader and the spawn machinery
the two test clients share are in `src/testing/internal/`, so no namespace publishes
them. `LspProcess`'s constructor stays private; `LspPositionIndex`'s is public,
because `make` is a function beside the class, and its documentation points to `make`.

`LspStdio` raises `LaunchFailedError`, declared in `src/internal/`, and reaches
nothing behind `./testing`.

An error that exists only behind `./testing` is named by no subpath. A consumer that
emits declarations annotates each export whose type holds `LspTestError`, such as the
effect of `LspProbe.initialize` or a function returning an `LspProcess`'s `handshake()`;
left inferred, its compiler reports TS2883. The annotation is what uses the import of
the `LspTestError` namespace: with an inferred type the import alone clears TS2883 but
fails `noUnusedLocals`. `__test__/integration/built-package.int.test.ts` compiles both forms.

### `@effected/lsp`

| Export | Contract |
| --- | --- |
| `LspFrame.encode` | `(message: unknown) => Uint8Array`. `Content-Length: N\r\n\r\n<body>` where the body is the message's JSON text and `N` is its UTF-8 **byte** length, never its UTF-16 length. A value JSON cannot encode is a caller bug and throws. |
| `LspFrame.decodeResult` | `(bytes: Uint8Array, offset?: number) => Result<LspFrame.Decoded, LspFrame.LspFrameError>`. The incremental primitive: every complete frame at the front of `bytes` is decoded, and the bytes of an incomplete trailing frame come back as `rest` for the caller to prepend to the next chunk. A chunk may split a header, a body, or a multi-byte character, and may hold several frames. `offset` is the stream position of `bytes[0]`, so an error names a stream position. |
| `LspFrame.decode` | The `Effect` form of `decodeResult` behind the `LspFrame.decode` span. |
| `LspFrame.decodeAllResult` / `decodeAll` | A complete buffer (`Uint8Array` or `string`, UTF-8 encoded first) to its messages; leftover bytes fail `Truncated`. For a collected stdout. |
| `LspFrame.decodeStream` | `Stream<Uint8Array, E, R> => Stream<unknown, E \| LspFrame.LspFrameError, R>`, threading `rest` and the stream offset across chunks; a stream that ends inside a frame fails `Truncated`. |
| `LspFrame.LspFrameError` | `Schema.TaggedError`: `code` (`MissingContentLength`, `InvalidContentLength`, `InvalidHeader`, `HeaderTooLarge`, `InvalidBody`, `Truncated`), `offset` (stream position of the frame's first byte) and an optional `cause` (the JSON or UTF-8 failure, as a defect value); `message` is a getter over them. |
| `LspMessage.LspMessage` | The JSON-RPC 2.0 message shape a frame body carries (type only). |
| `LspStdio.launch` | `<E, R>(program: Effect<LspStdio.SessionEnd, E, R>) => Effect<0 \| 1, Error, R>`. Provides `LogToStderr` to the whole program, maps its `LspStdio.SessionEnd` through `exitCode`, and reports any non-interrupt failure on stderr itself, re-raising it marked `Runtime.errorReported = false` with its original `Runtime.errorExitCode`. |
| `LspStdio.exitCode` | `(end: LspStdio.SessionEnd) => 0 \| 1`. 1 only when `exit` arrived without a prior `shutdown`; a stdin close (`"closed"`) is 0. |
| `LspStdio.makeTeardown` | `(host: LspStdio.ExitHost) => Runtime.Teardown`. A numeric success is the code (any other success 0), an interrupt-only exit is 0, anything else goes to `Runtime.defaultTeardown`; then `host.exit(code)`. |
| `LspStdio.SessionEnd` | `{ reason: "exit" \| "closed"; shutdownReceived: boolean }`, returned by the server's own message loop. |
| `LspStdio.ExitHost` | `{ exit: (code: number) => void }`; Node's `process` satisfies it. |
| `LspTrace.request` | `(method: string) => <A, E, R>(self: Effect<A, E, R>) => Effect<A, E, R>`, and the data-first `(self, method)`. Runs a request handler under one `effected.lsp.LspTrace.request` span carrying the method. See "Per-message spans" below. |
| `LspTrace.notification` | The same pair of signatures, under one `effected.lsp.LspTrace.notification` span. |
| `LspUri.toPath` | `(uri: string, options?: LspUri.Options) => Option<string>`. The absolute path a `file:` URI names, `.`/`..` removed, or `Option.none()` when it names none ([#1127](https://github.com/spencerbeggs/effected/issues/1127)). |
| `LspUri.fromPath` | `(path: string, options?: LspUri.Options) => string`. The `file:` URI of an absolute path; a path no URI can name faithfully throws `TypeError`. |
| `LspUri.Options` / `LspUri.Platform` | `{ platform?: "posix" \| "win32" }`, default `"posix"`. |
| `LspEdit.replacement` | `(before: string, after: string, options?: LspEdit.Options) => Option<LspEdit.TextEdit>`. The one minimal edit turning `before` into `after`, its range over `before`; `Option.none()` for identical texts. See "Text edits" below. |
| `LspEdit.makeWorkspaceEdit` | `(uri: string, version: number \| null, edits: ReadonlyArray<LspEdit.TextEdit>) => LspEdit.WorkspaceEdit`. One `documentChanges` entry, a `TextDocumentEdit` whose `textDocument` is `{ uri, version }` (LSP 3.17's `OptionalVersionedTextDocumentIdentifier`; `null` for a document not open); `edits` is copied. |
| `LspWatchedFiles.registrationResult` | `(capabilities: LspWatchedFiles.Capabilities, options: { id: string; watchers: ReadonlyArray<LspWatchedFiles.FileWatcher> }) => Result<LspWatchedFiles.Registration, LspWatchedFiles.LspWatchedFilesUnsupportedError>`. The register and unregister requests of one dynamic `workspace/didChangeWatchedFiles` registration, or the capability the client lacks. See "Watched files" below. |
| `LspWatchedFiles.LspWatchedFilesUnsupportedError` | `Schema.TaggedError`: `capability` is `"dynamicRegistration"` or `"relativePatternSupport"`. |
| `LspWatchedFiles.FileWatcher` / `LspWatchedFiles.RelativePattern` / `LspWatchedFiles.Capabilities` / `LspWatchedFiles.Registration` | The wire shapes it reads and builds (types only), assignable to and from `vscode-languageserver-protocol`'s. |
| `LspEdit.Options` / `LspPositionIndex.Encoding` | `{ encoding?: "utf-8" \| "utf-16" \| "utf-32" }`, LSP's `PositionEncodingKind`, default `"utf-16"`. |
| `LspPositionIndex.make` | `(text: string, encoding?: LspPositionIndex.Encoding) => LspPositionIndex.LspPositionIndex`. One `O(n)` scan; instances carry `text`, `encoding`, `lineCount`, `positionAt(offset): LspPositionIndex.Position` and `offsetAt(position): number`, each `O(log n)`. Offsets are UTF-16 code-unit indexes. See "Positions" below. |
| `LspPositionIndex.Position` / `LspEdit.Range` / `LspEdit.TextEdit` / `LspEdit.TextDocumentEdit` / `LspEdit.WorkspaceEdit` | The LSP 3.17 wire shapes, as plain interfaces (types only). The two arrays (`edits`, `documentChanges`) are mutable `Array`s so a value assigns to `vscode-languageserver-types`' own types. |

Decoding rules: header fields end `\r\n`, the header ends `\r\n\r\n`,
names are case-insensitive, `Content-Length` must be one decimal safe
integer, unknown fields (`Content-Type`) are ignored, and a header longer
than 8 KiB without its terminator fails `HeaderTooLarge` rather than
buffering without bound. The body must be valid UTF-8 and valid JSON.

### `@effected/lsp/testing`

| Export | Contract |
| --- | --- |
| `LspProbe.initialize` | `(command: ChildProcess.Command, options?: LspProbe.Options) => Effect<LspProbe.Result, LspTestError.LspTestError \| PlatformError, ChildProcessSpawner>`. Spawns the bin and runs the whole lifecycle: `initialize` (id 1) → its response → `initialized` → `shutdown` (id 2) → its response → `exit`, then waits for the exit code with stdin still open. |
| `LspProcess.HandshakeOptions` | `initialize`'s parameters: `rootUri` and `processId` (default `null`), `capabilities` (default `{}`), `initializationOptions` (omitted unless given). |
| `LspProbe.Options` | `LspProcess.HandshakeOptions` plus `timeout` (default 30 seconds, over the whole exchange). |
| `LspProbe.Result` | `response` (id 1, an error response included), `shutdown` (id 2), `messages` (every frame the server sent, in order), `stderr`, `exitCode`. |
| `LspProcess.spawn` | `(command: ChildProcess.Command) => Effect<LspProcess.LspProcess, PlatformError, ChildProcessSpawner \| Scope>`. A child for the life of the scope. Instances: `send` (one `LspFrame.encode` frame), `sendRaw` (bytes as given), `nextMessage` and `readUntilResponse(id)` (`{ response, seen }`), `closeStdin` (`Queue.end`), `exitCode`, `stderrSoFar`, `stderrUntil(predicate, { timeout })`, `stderrFinal`, `stdoutSoFar` and `stdoutFinal` (raw bytes), `assertOnlyFrames`, `handshake(options?)` (sends `initialize` as id 1, reads its response, sends `initialized` when it succeeded, and answers the response), `connected` (`true` once a reader has read an error-free answer to an `initialize` request, sent by `handshake` or by `send`), `pid`, and `kill(signal?)` (`SIGTERM` by default, then waits for the exit with no time limit; a signal that does not end the server goes through `process.kill(server.pid, signal)` instead). |
| `assertOnlyFrames` of an instance | Waits for stdout to end, then `LspFrame.decodeAllResult` over the raw capture: a stray byte before, between or after the frames, or a stream ending inside one, fails `InvalidFrame` with the offset and an excerpt; a body that is no JSON-RPC message fails `NotJsonRpc`. Returns every message. |
| `LspProcess.StderrUntilOptions` | `timeout`, real time. |
| `LspTestError.LspTestError` | `Schema.TaggedError` with `reason` (`StreamEnded`, `InvalidFrame`, `NotJsonRpc`, `TimedOut`), `message`, and the optional `stderr` (the server's stderr for `StreamEnded` and `TimedOut`, whole when the probe waited for the exit, so far otherwise) and `stdout` (the offending frame's start, JSON-quoted, for `InvalidFrame` or a stream ending inside a frame; the body for `NotJsonRpc`), mirroring `McpTestFailure`. `message` never carries what the server wrote; `messageWithOutput()` is the message, then `:\n` and the last 2000 characters of `stderr`, or of `stdout` when stderr is blank. |

## Load-bearing decisions

- **`LspStdio.launch` reports a failure itself, on stderr.** `runMain`
  logs an unhandled failure via `Effect.tapCause` on the outermost fiber,
  outside every `Effect.provide` the program applies, so a `LogToStderr`
  provided inside never reaches it, and Effect's default logger writes
  through `console.log` — the wire. okfit hit it as a missing `HOME`
  failing a platform layer. `launch` catches the cause inside its own
  `LogToStderr` provision, logs it, and fails with an internal
  `LaunchFailedError` marked `Runtime.errorReported = false`, the
  `McpStdio.launch` shape. `runMain`'s `disableErrorReporting` would also
  silence the leak, but only in a consumer that remembers to pass it; the
  marker travels with the failure.
- **The shutdown/exit state lives in the server's message loop.** The kit
  owns no loop, so it cannot observe `shutdown` or `exit`. The program
  returns an `LspStdio.SessionEnd` and `LspStdio.exitCode` applies the
  specification's rule. okfit's own transport already reports exactly
  this shape (`ListenOutcome`).
- **`LspStdio.makeTeardown` always ends the process through its host.**
  `runMain` exits the process itself only for a non-zero code or a
  signal, and leaves code 0 to the event loop draining. Any handle the
  server does not own stops it draining, and after `exit` stdin is still
  open: okfit met the hang through `vscode-languageserver`'s
  `--clientProcessId` liveness interval, and a raw `process.stdin` listener
  sits the same way until the client closes the pipe. `NodeStdio`'s stdin
  is not such a handle: it pauses `process.stdin` once its last reader
  stops, so a server that holds nothing else drains on its own (probed on
  both sides of that change). There is deliberately no drain-only
  teardown; `LspStdio.test.ts` pins the hang with a no-op host and a held
  interval as the control. The process arrives as a structural
  parameter, so `src/` still never reads it.
- **One stdout reader.** `LspProbe` runs on the same internal machinery as
  `LspProcess`, with an option that folds the exit code into
  `StreamEnded`'s message and the whole stderr onto its `stderr` field
  (safe only under the probe's own timeout). `LspProbe` and
  the client's `handshake` build the same `initialize` request. The
  raw capture sits ahead of the decoder, so `assertOnlyFrames` checks
  every byte even after a frame error stopped decoding.

- **The probe sends `initialized`.** The LSP specification requires the
  client to send it after the `initialize` result and before any other
  request or notification, `shutdown` included. A server is entitled to
  refuse anything sent before it, so a probe that skipped it would test a
  sequence no editor sends. It is skipped only when `initialize` answered
  with an error.
- **Stdin stays open after `exit`.** The specification makes the server
  terminate itself on `exit`; the client is not required to close the
  pipe. A probe that closed stdin would pass a server that ignores `exit`
  and only stops at EOF — which an editor never triggers, so that server
  hangs in the field. Such a server fails the probe's `TimedOut` instead.
- **Exit code 0 means `shutdown` preceded `exit`.** The specification's
  own rule (1 when `exit` arrives without `shutdown`); the caller asserts
  `exitCode === 0`, `response.error === undefined` and an empty `stderr`.
- **Server requests are recorded, never answered.** A server may send
  `client/registerCapability` or `window/workDoneProgress/create` during
  the lifecycle; the probe leaves them in `messages` and answers nothing,
  because no answer is right for every method and a boot proof does not
  need one.
- **Never hangs.** Every wait reads a queue the stdout reader ends or
  fails, and the whole exchange sits under one timeout whose failure names
  the step it was waiting on and carries the stderr so far on `stderr`.
  Closing the probe's scope kills the child.
- **No span exit or message holds what the server wrote.** An
  `LspTestError`'s `message` names the step, the exit code or the frame
  rule and byte offset, never the server's output, which stays on `stderr`
  and `stdout`. The `effected.lsp.LspProbe.initialize` span is veiled with
  `SpanVeil.veil` from [`@effected/telemetry`](telemetry.md): it
  ends with an empty stand-in for the result (which holds the server's
  messages and stderr) and with the failure stripped of `stderr` and
  `stdout`, and the caller receives both whole. The kit rule is in
  [observability standards](../conventions/observability-standards.md#data-safety);
  `__test__/LspProbe.leak.test.ts` pins it.
- **The `./testing` split mirrors `@effected/mcp-kit`.** Test tooling never
  enters a runtime graph; `entrypoints.test.ts` pins that nothing
  reachable from `.` imports the probe, with a positive control.

## Per-message spans (`LspTrace`)

`LspTrace` is two functions and no service. The consumer's dispatcher wraps
each handler's effect in one, once per message, so every span the handler
opens is a child of that message's span rather than a root of its own, and a
crash guard that flushes on exit has an open span to flush. The rulings:

- **The span is named for the kind of message, and the method is an
  attribute.** The names are `effected.lsp.LspTrace.request` and
  `effected.lsp.LspTrace.notification`; the method is `effected.lsp.method`,
  the one key in the package's `Attr` registry (`src/internal/telemetry.ts`).
  The caller passes the method the handler is registered for, so the
  attribute's values stay the server's own bounded set. See the
  [observability standards](../conventions/observability-standards.md).
- **Nothing from `params` is recorded, and no request id.** A span holds the
  method alone.
- **A `server`-kind span at the default level.** It follows the fiber's
  current span, as any span does: a dispatcher run on a fiber that holds no
  process-long span makes each message a trace of its own. `LspStdio.launch`
  opens no span.
- **A failure sets `error.type`, never a message.** A handler failure or
  defect ends the span failed, with `error.type` the failure's `_tag`, else
  its class name, else `_OTHER` (a plain object's `Object` names no type, so
  it is `_OTHER` too). A cancelled request (`$/cancelRequest`, or the
  server's scope closing) interrupts the handler: the span ends interrupted,
  with no `error.type`.
- **Both are dual**: `handler(params).pipe(LspTrace.request(method))` or
  `LspTrace.request(handler(params), method)`.

`__test__/LspTrace.test.ts` pins them.

## `file:` URIs and paths (`LspUri`)

Every server converts between `textDocument.uri` and a path, and okfit's
`@okfit/lsp` wrapped `node:url` to do it, returning `Option.none()` for
`untitled:` rather than letting `fileURLToPath` throw. `LspUri` is that
conversion, pure, so it runs in a worker and keeps `src/` free of `node:`.
It follows RFC 8089 and RFC 3986 and agrees with Node's `fileURLToPath` /
`pathToFileURL` and `vscode-uri` where they agree; the rulings where they
do not:

- **The platform is a parameter**, never `process.platform`: the boundary
  test forbids the read, and a test converts both syntaxes on one host.
- **`toPath` answers `Option.none()`, never throws**, per the kit's
  [lookup convention](../conventions/lookups-return-option.md): for a
  non-`file:` scheme, a malformed escape or invalid UTF-8, a relative
  `file:` URI, a `%2F` inside a segment (or `%5C` under `"win32"`), which
  would smuggle a separator into one name, a `%00`, a host under `"posix"`,
  and a rooted path with no drive or share under `"win32"`. Node throws for
  each of these.
- **`toPath` never answers a path `fromPath` would refuse**, and the two
  share one refusal for Win32 paths, so they cannot drift. A security review
  of the first cut found `file://./pipe/evil` read as `\\.\pipe\evil` and
  `file://%3F/C:/x` as `\\?\C:\x`: device and namespace paths that
  `fromPath` refused to write. A host must now be a plain hostname
  (dot-separated labels of ASCII letters, digits, `-` and `_`), whether in
  the authority or spelled inside the path (`file:////server/…`, checked
  after the segment is decoded). The authority is matched as written, never
  percent-decoded, so a percent-encoded host, a `.` or `?` host, a
  separator, `%`, NUL,
  userinfo, a port or an IPv6 literal is `Option.none()`, as is a UNC share
  of `.` or `..`. `fromPath` throws the same cases, and names a `\\?\`,
  `\\.\` or `\??\` prefix as a device or namespace path.
- **No segment win32 would open as something else**, in either direction,
  through the same shared check, applied to the share and every segment
  after the root once `.` and `..` are removed. Node reads `file:///c:/con`
  as `c:\con` (the console device) and `file:///c:/a/b:stream` as an NTFS
  alternate data stream; `LspUri` answers `Option.none()` and `fromPath`
  throws. Refused: a DOS device name, `@effected/walker`'s win32
  `reservedName` set exactly (`CON`, `PRN`, `AUX`, `NUL`, `COM0`-`COM9`,
  `LPT0`-`LPT9`, the superscript-digit `COM`/`LPT` variants, `CONIN$`,
  `CONOUT$`; any case, trailing spaces, with or without an extension:
  `nul.txt`, `con .txt`); any `:` in a segment after the drive; and a
  segment ending in a dot or a space. That last rule is wider than walker's,
  which refuses only a segment made of nothing but dots and spaces: walker
  confines a name inside a base, where `a.` is merely another spelling of
  `a` under the same base, while a URI names one file, and `c:\a.` and
  `c:\a` would be two URIs for the file win32 opens as `c:\a`. Walker is not
  imported; `lsp` takes no `@effected/*` edge but `telemetry`, so the pattern is copied.
- **Dot segments are removed in both directions** (RFC 3986 §5.2.4),
  encoded ones (`%2E%2E`) included, and never climb above the root, a drive
  or a UNC share: a URI is never a traversal. Node's `pathToFileURL` resolves
  through `path.resolve`, which drops a trailing slash and climbs above a
  share; `LspUri` keeps the slash and the share.
- **The drive letter is lowercase both ways**, as `vscode-uri`'s `fsPath`
  makes it: `file:///C:/a`, `file:///c:/a` and VS Code's own `file:///c%3A/a`
  all read as `c:\a`, so the paths of one file agree however a client spelled
  its URI. `fromPath` writes `file:///c:/a`, RFC 8089's form with the colon
  literal, which `vscode-uri` and Node both read.
- **`fromPath` encodes everything outside RFC 3986's unreserved set**, `/`
  aside, non-ASCII as uppercase UTF-8 escapes, as `vscode-uri` does (Node
  leaves `!'()*` and some sub-delims bare). A non-absolute path, a NUL, a
  lone surrogate, a Win32 device or namespace path (`\\?\`, `\\.\`,
  `\??\`) or a malformed UNC root throws a `TypeError`: a programmer
  error, since no URI names them faithfully.
- **`localhost` is the local machine** (RFC 8089 §2); any other host is a
  UNC path under `"win32"`, lowercased, and none under `"posix"`. So
  `file://localhost/share/x` is `Option.none()` under `"win32"`, and a UNC
  path on a server literally named `localhost` is written with the host
  inside the path, `file:////localhost/share/x`, which `toPath` reads back
  as `\\localhost\share\x`; every other server keeps
  `file://server/share/x`, so the round trip holds for every UNC server.
  Node, probed as the reference reader with `windows: true`, refuses both
  spellings ("File URL path must be absolute": its WHATWG parser empties a
  `localhost` host), and its `pathToFileURL` writes `\\localhost\share\x` as
  `file:///share/x`, a different file. A query or
  fragment is ignored, as Node ignores it. An IDN host is accepted only in
  its ASCII (punycode) form; neither direction converts it.

`__test__/LspUri.test.ts` pins every case above and runs a differential
against `node:url` over every path of up to three segments from an
adversarial segment alphabet (spaces, `%`, `%2F`, `#?`, non-ASCII, astral,
`.`, `..`, empty, and `x:y` under posix only), for posix, drive and UNC
paths, plus a `\\localhost\share` corpus for the round trip alone: Node's reader reads the
URIs `LspUri` writes as `LspUri` reads them, `LspUri` reads the URIs Node
writes as Node reads them (drive case aside, and refusing the shareless UNC
URIs Node's resolver produces), and `toPath(fromPath(p))` is a fixed point
that is `p` itself for a dot-free path. A second enumeration, over every
`file:` URI of up to three segments from an alphabet of device-reaching
tokens (`.`, `?`, encoded separators, `%25`, `%00`, drive segments,
userinfo, ports, DOS device names, `:` streams, and trailing dots and
spaces), asserts on both platforms that every path `toPath`
answers is one `fromPath` writes.

`LspUri` converts no positions. A server converting offsets to LSP
positions uses `LspPositionIndex` (below), which honours the negotiated
encoding. `@effected/source`'s `LineIndex` shares its line model (its
default `"lsp"` rule breaks at `\n`, `\r\n` and a lone `\r`) but counts
UTF-16 only, by design, so it serves a format package's diagnostics and a
`"utf-16"` session, not a `"utf-8"` or `"utf-32"` one. The package takes no
`@effected/source` edge either way: the boundary test allows `@effected/telemetry` in
the three modules that open spans and no other `@effected/*` import in `src/`.

## Text edits (`LspEdit`)

okfit's language server hand-rolled `replacementEdit(before, after)` for
its migration quick fixes ([#1458](https://github.com/spencerbeggs/effected/issues/1458));
`LspEdit` is that helper, pure, with the encoding negotiated rather than
assumed. The rulings:

- **One minimal edit.** The longest common prefix is trimmed, then the
  longest common suffix that does not overlap it. The prefix settles
  (below) before the suffix is scanned, so a unit the prefix gives back
  can still join the suffix: `"\r"` to `"\r\n\r"` is an insertion of
  `"\r\n"` at `0:0`, not a replacement of the whole text. The property
  test found that case against a first cut that scanned both ends first.
- **Never split a surrogate pair or a `\r\n`.** Either end steps back one
  unit when it would fall between a pair's halves or between `\r` and
  `\n`, checked in both texts: the unit before a split is shared, the one
  after it is not, and a split in `after` alone would leave a stray half
  or a bare `\n` in `newText`. One step settles it, since a pair and a
  `\r\n` share no code unit. A `\r\n` has no position inside it (the
  specification makes it one line break), and under `"utf-8"` or
  `"utf-32"` no `character` addresses half a pair.
- **Lines end at `\n`, `\r\n` or a lone `\r`**, the specification's three
  line endings.
- **The encoding is a parameter**, default `"utf-16"` (code units);
  `"utf-8"` counts bytes and `"utf-32"` code points. A lone surrogate is
  one code point and three UTF-8 bytes, the bytes of the U+FFFD a UTF-8
  encoder writes for it.
- **A shared BOM is never covered.** It falls in the common prefix, so an
  editor buffer that keeps its BOM never loses or doubles it. Positions
  count it as the first character of line 0, since they are over the text
  as given, which is the buffer as the client holds it.
- **Identical texts answer `Option.none()`**, not okfit's empty edit at
  `0:0`: a caller then offers no quick fix and sends no
  `workspace/applyEdit` that changes nothing. `Option.toArray` feeds the
  result straight into `LspEdit.makeWorkspaceEdit`.
- **Plain interfaces, not Schema classes**, as `LspMessage` is: the values
  are built here and sent, never decoded, so a schema would only add a
  constructor between the computation and the wire.

`__test__/LspEdit.test.ts` pins each case; `LspEdit.property.test.ts`
generates text pairs from a token alphabet built to collide (shared high
and low surrogates, lone halves, all three line endings, a BOM) and checks,
under every encoding, that applying the edit gives `after` through an
oracle that shares no code with `LspEdit`, and that the edit is minimal,
never splits a unit, and never covers a shared BOM.

## Positions (`LspPositionIndex`)

The one offset↔position converter in the package; `LspEdit` builds its
ranges through it. The rulings:

- **A prebuilt index, not a static per call.** A server converts every
  diagnostic of a document, so `make` scans once and each lookup is a
  binary search for the line. Under `"utf-8"` and `"utf-32"` the index also
  keeps the running unit count every 64 code units, so a lookup scans at
  most 64 units past a checkpoint: `O(log n)` even on a minified one-line
  file, where a rescan of the line per lookup is quadratic in the
  diagnostics. `LspPositionIndex.hostile.test.ts` pins it with `Growth`
  (a lookup that ignored the checkpoints grew 18x at 4x the size against a
  bound of 10). No one-shot function duplicates the instance methods,
  following `LineIndex`, whose docs record that API Extractor cannot link
  both: `LspPositionIndex.make(text).positionAt(offset)` is the one-shot.
- **Out-of-range input clamps; there is no `Option`.** The specification
  prescribes the answer for a `character` past its line ("it defaults back
  to the line length"), so the clamp is not a miss and the
  [lookup convention](../conventions/lookups-return-option.md) does not
  reach it. The clamps match `LineIndex` and
  `vscode-languageserver-textdocument`: offsets to `[0, length]`, a line
  outside the text to its start or end, a character to its line's
  `[start, end]` before the terminator. A non-integer throws `RangeError`.
- **Nothing is answered inside a unit.** An offset between `\r` and `\n`
  reads as the end of its line; an offset between a pair's halves reads as
  the pair's start under every encoding; a `character` inside a code point
  (a pair under `"utf-16"`, a character's bytes under `"utf-8"`) reads as
  that code point's start. `LineIndex` leaves the pair case to the client;
  here a client's mid-pair position never produces an offset that would
  split a character when edited.
- **`offsetAt` inverts `positionAt` exactly** at every code-point boundary
  outside a `\r\n`, under every encoding. The property test checks both
  against the test's own oracle (a regular-expression line count and a
  code-point walk), and a unit test walks every boundary of a long mixed
  line across many checkpoints.
- **`src/` must stay erasable TypeScript.** `__test__/fixtures/lsp-main.ts`
  runs `src/` under Node's strip-only type stripping, which refuses a
  constructor parameter property (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`); the
  index declares its fields instead. Every `LspStdio` real-process test
  fails at load if one creeps in.

## Watched files (`LspWatchedFiles`)

okfit needs changes to a shared profile or a mounted bundle that lies
outside the files its clients were configured to watch. The protocol's only
way for a server to choose is to register
`workspace/didChangeWatchedFiles` dynamically. The rulings:

- **It builds the requests and sends nothing**, because the kit owns no
  message loop. Each is a `{ method, params }` value. `unregister` carries
  the specification's misspelled `unregisterations`, the one name a client
  reads.
- **Only a literal `true` declares a capability.** The capabilities come off
  the wire unchecked, so a `null` or a string reads as undeclared.
- **The registration is refused whole.** With one relative watcher and no
  `relativePatternSupport`, registering only the string globs would leave a
  caller that believes the relative one is live. The refusal names the
  capability, so the caller can retry with string globs.
- **A relative pattern is never rewritten as an absolute string glob.** LSP
  3.17 matches a string glob against the workspace, so a client may accept
  the registration and never report a file outside it.
- **The failure is a tagged error in a `Result`**, not an `Option`: which
  capability is missing decides what the caller does next.

`__test__/LspWatchedFiles.test.ts` pins them.

## See also

- [`@effected/mcp-kit`](mcp-kit.md) — `McpStdio`, `McpProbe` and `McpProcess`,
  the MCP halves of the same surfaces.
- [Add a kit package](../runbooks/add-a-kit-package.md)
