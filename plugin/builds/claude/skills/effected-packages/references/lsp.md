# @effected/lsp

Language Server Protocol base-protocol framing as pure functions, an `LspStdio` launcher for an Effect Language Server over stdio, plus a `./testing` subpath whose `LspProbe` proves a Language Server bin boots and whose `LspProcess` drives one frame by frame — the LSP twins of `@effected/mcp-kit`'s `McpStdio`, `McpProbe` and `McpProcess`. `effect` is the only peer, and the pure `@effected/telemetry` the only `@effected/*` edge — no `@effect/platform*` package, no `node:` import, no `process` read and no `console.*` call anywhere in `src/`. Not an LSP server framework: the message loop and every handler stay with whatever the consumer serves the protocol with (`vscode-languageserver` behind an Effect program is the expected subject).

## Import

```ts
import { LspEdit, LspFrame, LspPositionIndex, LspStdio, LspTrace, LspUri, LspWatchedFiles } from "@effected/lsp";
import type * as LspMessage from "@effected/lsp/LspMessage";
import { LspProbe, LspProcess, LspTestError } from "@effected/lsp/testing";
```

Each module is a namespace on the root and a subpath of the same name (`@effected/lsp/LspFrame`). A class or type named after its module is read through it: `LspPositionIndex.LspPositionIndex`, `LspMessage.LspMessage`, `LspProcess.LspProcess`, `LspTestError.LspTestError`. Everything else is a member of the module: `LspStdio.SessionEnd`, `LspEdit.TextEdit`, `LspFrame.LspFrameError`.

`./testing` is a separate entry, so the test clients never enter a runtime import graph; its modules have no subpath, and a reachability test pins that `.` never reaches them.

In a package that emits declarations, annotate every export whose type holds `LspTestError`: the effect of `LspProbe.initialize`, or a function that returns a read of an `LspProcess`, such as `handshake()`. Left inferred, the compiler reports TS2883. Importing the `LspTestError` namespace without the annotation is not enough: the import is unused, so `noUnusedLocals` reports it and an unused-import lint fix removes it.

```ts
import type { LspMessage } from "@effected/lsp";
import { LspProbe, type LspProcess, type LspTestError } from "@effected/lsp/testing";
import type { Effect } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

export const probed: Effect.Effect<
  LspProbe.Result,
  LspTestError.LspTestError | PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> = LspProbe.initialize(ChildProcess.make("my-lsp", ["--stdio"]));

export const greet = (
  server: LspProcess.LspProcess,
): Effect.Effect<LspMessage.LspMessage, LspTestError.LspTestError> => server.handshake();
```

## Feature surface

| Reach for | When |
| --- | --- |
| `LspFrame.encode(message)` | writing an LSP frame — `Content-Length` is the UTF-8 **byte** length, never `body.length` |
| `LspFrame.decodeResult(bytes, offset?)` / `decode` | decoding a buffer that may end mid-frame: every complete frame plus the bytes of the incomplete one as `rest` |
| `LspFrame.decodeAllResult(input)` / `decodeAll` | decoding a collected stdout (`string` or `Uint8Array`); leftover bytes fail `Truncated` |
| `LspFrame.decodeStream(stream)` | turning a `Stream` of byte chunks (a child's stdout) into a `Stream` of messages |
| `LspStdio.launch(program)` + `LspStdio.makeTeardown(process)` | the `main.ts` of an Effect Language Server over stdio: failures reported on stderr, never stdout; the specification's exit code; the process ends on `exit` |
| `ProcessTelemetry.make({ layer, flush })` from `@effected/kit` | exporting telemetry from the server: its `layer` into the program under `LspStdio.launch`, its `beforeExit` to `guard.useBeforeExit` under `ProcessGuard.run`, with the exporter's logs kept off the wire (the telemetry skill's language-server page) |
| `LspTrace.request(method)` / `LspTrace.notification(method)` | a span per message: the server's own dispatcher wraps each handler's effect, once per message, so the handler's spans have a parent. Nothing in the kit opens these spans for you |
| `LspStdio.exitCode(end)` | the specification's rule on its own: `exit` without `shutdown` is 1, else 0 |
| `LspUri.toPath(uri, { platform })` / `LspUri.fromPath(path, { platform })` | a `textDocument.uri` to a file-system path (`Option.none()` for `untitled:` and every other non-path URI) and back — instead of `node:url`'s `fileURLToPath`, which throws, and is not available in a worker |
| `LspPositionIndex.make(text, encoding?)` | converting between string offsets and LSP positions under the negotiated position encoding, many times over one text |
| `LspEdit.replacement(before, after, { encoding? })` + `LspEdit.makeWorkspaceEdit(uri, version, edits)` | turning a rewritten document into the one minimal `TextEdit`, and a versioned `WorkspaceEdit` for `workspace/applyEdit` |
| `LspWatchedFiles.registrationResult(capabilities, { id, watchers })` | asking the client to watch files the server chooses, such as a config outside every workspace folder: the `client/registerCapability` and `client/unregisterCapability` requests, or why this client takes none |
| `LspProbe.initialize(command, options?)` | the LSP half of a packed-install proof: `initialize` → `initialized` → `shutdown` → `exit`, exit 0 |
| `LspProcess.spawn(command)` | a test that drives a server bin message by message, waits on a stderr report, or proves stdout held only frames (`assertOnlyFrames`) |

## Core API

- **`LspFrame`** — `encode(message: unknown): Uint8Array` throws only on a value JSON cannot encode (a caller bug). `decodeResult(bytes, offset = 0): Result<LspFrame.Decoded, LspFrame.LspFrameError>` is the sync primitive; `rest` is a copy, and `offset` is the stream position of `bytes[0]` so an error names a stream position. Header fields end `\r\n`, the block ends `\r\n\r\n`, names are case-insensitive, `Content-Type` and other unknown fields are ignored, `Content-Length` must be one decimal safe integer, and a header past 8 KiB without its terminator fails `HeaderTooLarge` instead of buffering without bound. The body must be valid UTF-8 (decoded `fatal`) and valid JSON. `decodeStream` threads `rest` and the offset across chunks and fails `Truncated` when the stream ends inside a frame.
- **`LspFrame.LspFrameError`** — `Schema.TaggedError` with `code` (`MissingContentLength` · `InvalidContentLength` · `InvalidHeader` · `HeaderTooLarge` · `InvalidBody` · `Truncated`; the literal schema is `LspFrame.ErrorCode`), `offset`, an optional JSON-quoted `excerpt` of the frame's first 80 bytes, and an optional `cause` (the UTF-8 or JSON failure as the original value). `message` is a getter. A log line a server writes to stdout before its first frame lands as `InvalidHeader`, with the line in the excerpt.
- **`LspProbe.initialize`** (`./testing`) — `(command: ChildProcess.Command, options?: LspProbe.Options) => Effect<LspProbe.Result, LspTestError.LspTestError | PlatformError, ChildProcessSpawner>`. Sends `initialize` (id 1; `processId` and `rootUri` `null`, `capabilities` `{}`, `initializationOptions` only when given), waits for its response, sends `initialized` (skipped only when `initialize` answered an error), `shutdown` (id 2), waits, sends `exit`, and waits for the exit code **with stdin still open**. Returns `{ response, shutdown, messages, stderr, exitCode }`; `messages` holds every server message in order, including server→client requests, which the probe never answers. Assert `response.error === undefined`, `exitCode === 0` (the spec's code for `exit` after `shutdown`) and, for a clean boot, `stderr === ""`.
- **`LspStdio`** — `launch<E, R>(program: Effect<LspStdio.SessionEnd, E, R>): Effect<0 | 1, Error, R>` provides `LogToStderr` to the whole program, maps the `LspStdio.SessionEnd` (`{ reason: "exit" | "closed", shutdownReceived }`, returned by the server's own message loop) through `exitCode`, and reports a non-interrupt failure on stderr itself, re-raising it marked already reported with its exit code kept. `makeTeardown(host: LspStdio.ExitHost): Runtime.Teardown` returns a teardown that hands a numeric success on as the code, maps interrupt-only to 0, defers anything else to `Runtime.defaultTeardown`, then calls `host.exit(code)` — pass `process`. `exitCode(end)` is 1 only for `exit` without `shutdown`.
- **`LspTrace`** — two dual combinators, `request` and `notification`: `(method: string) => <A, E, R>(self: Effect<A, E, R>) => Effect<A, E, R>`, or `LspTrace.request(self, method)`. Each runs the handler under one `server`-kind span at the default level, named `effected.lsp.LspTrace.request` or `effected.lsp.LspTrace.notification`, with one attribute, `effected.lsp.method`: pass the method the handler is registered for, so its values stay the server's bounded set. Nothing from `params` and no request id is recorded. A failure or defect ends the span failed with `error.type` set to the error's `_tag` (else its class name, else `_OTHER`), never its message; a cancelled request (`$/cancelRequest`, or the server's scope closing) interrupts the handler and ends the span interrupted with no `error.type`. The kit owns no message loop and `LspStdio.launch` opens no span, so a handler you do not wrap runs with no message span. **The span parents under the fiber's current span**: run the dispatcher on a fiber that holds no process-long span, or every request lands in one trace under it.
- **`LspUri`** — pure (no `node:url`, no `process` read). `toPath(uri, options?: LspUri.Options): Option<string>`; `fromPath(path, options?): string`. `LspUri.Options.platform` is `"posix"` (default) or `"win32"`, always explicit — pick it at the edge (`process.platform === "win32"`). `toPath` answers `Option.none()` for a non-`file:` scheme, a malformed escape or invalid UTF-8, a relative `file:` URI, a `%2F` in a segment (and `%5C` under `"win32"`), a `%00`, a host under `"posix"` (`localhost` is the local machine), a rooted path with no drive or share under `"win32"`, and any Win32 device or namespace path or malformed UNC root: a host must be a plain hostname, and an authority is never percent-decoded (so `file://./pipe/x`, `file://%3F/C:/x` and `file:////./x` are `Option.none()`), and a share is never `.` or `..`. Under `"win32"` both directions also refuse a segment win32 would open as something else: a DOS device name (`CON`, `PRN`, `AUX`, `NUL`, `COM0`-`COM9`, `LPT0`-`LPT9` and their superscript-digit variants, `CONIN$`, `CONOUT$`; any case, with or without an extension, so `file:///c:/con` and `file:///c:/a/nul.txt` are `Option.none()`), a `:` after the drive (an alternate data stream, `file:///c:/a/b:stream`), and a segment ending in a dot or a space. `toPath` never answers a path `fromPath` would refuse. Both directions remove `.`/`..` segments (encoded too) and never climb above the root, drive or share. A Windows drive letter is lowercase both ways (`file:///C:/a`, `file:///c%3A/a` → `c:\a`; `C:\a` → `file:///c:/a`); UNC is `file://server/share/…` ↔ `\\server\share\…`, except a server named `localhost`, which `fromPath` writes as `file:////localhost/share/…` because `file://localhost/share/…` is the local machine (none under `"win32"`, as Node refuses it too). `fromPath` encodes everything outside RFC 3986's unreserved set (`/` aside), as `vscode-uri` does, and throws `TypeError` for a non-absolute path, a NUL, a lone surrogate, a `\\?\`, `\\.\` or `\??\` device or namespace path, or a UNC path whose server is not a plain hostname or whose share is missing, `.` or `..`. A query or fragment is ignored.
- **`LspPositionIndex`** — `make(text, encoding: "utf-8" | "utf-16" | "utf-32" = "utf-16")` builds the index, an `LspPositionIndex.LspPositionIndex`, once; `positionAt(offset): LspPositionIndex.Position` (`{ line, character }`) and `offsetAt(position): number` then convert between a UTF-16 string offset and a position counted in the encoding the client negotiated, and `lineCount` is at least 1. Lines end at `\n`, `\r\n` and a lone `\r`. Out-of-range input is clamped, never thrown: a `character` past the line's end reads as the line's end. A position never names half a code point or the inside of a `\r\n`. A value that is not an integer throws a `RangeError`.
- **`LspEdit`** — pure. `replacement(before, after, options?: LspEdit.Options): Option<LspEdit.TextEdit>` is the one minimal edit that turns `before` into `after`, with its range over `before`; identical texts answer `Option.none()`, so no empty edit is sent. The range never splits a surrogate pair or a `\r\n`. `workspace(uri, version, edits): LspEdit.WorkspaceEdit` wraps edits for one document as a single versioned `documentChanges` entry, which a client refuses when its buffer has moved past `version`; pass `null` for a document that is not open. The client must have advertised `workspace.workspaceEdit.documentChanges`.
- **`LspWatchedFiles`** — pure. `registrationResult(capabilities, { id, watchers }): Result<LspWatchedFiles.Registration, LspWatchedFiles.LspWatchedFilesUnsupportedError>`, where `capabilities` is `initialize`'s `params.capabilities`. The success is `{ register, unregister }`, each a `{ method, params }` the server sends itself, after the client's `initialized`. A watcher is an LSP `FileSystemWatcher`: `globPattern` is a string glob, matched against the workspace, or `{ baseUri, pattern }`, whose `baseUri` (write it with `LspUri.fromPath`) may lie outside it; `kind` sums 1 (create), 2 (change) and 4 (delete). The failure's `capability` is `"dynamicRegistration"` (the client takes no watchers from a server) or `"relativePatternSupport"` (it would take these if none were relative). The registration is refused whole, and a relative pattern is never rewritten as an absolute string glob, which a client may silently never match.
- **`LspProcess`** (`./testing`) — `spawn(command): Effect<LspProcess.LspProcess, PlatformError, ChildProcessSpawner | Scope>`. Instances: `send` (an `LspFrame.encode` frame), `sendRaw` (bytes as given), `nextMessage`, `readUntilResponse(id)` → `{ response, seen }`, `closeStdin` (`Queue.end`), `exitCode`, `stderrSoFar`, `stderrUntil(predicate, { timeout })` (event-driven; fails `StreamEnded` or `TimedOut`), `stderrFinal`, `stdoutSoFar` / `stdoutFinal` (raw bytes), `assertOnlyFrames` (waits for stdout to end; `InvalidFrame` on any byte outside a well-formed frame, `NotJsonRpc` on a non-JSON-RPC body; returns every message), `handshake(options?)` (`initialize` with id 1, then `initialized` unless it was refused; answers the response), `connected` (`true` once a successful `initialize` response has been read, the earliest moment a client sees the server serving), `pid`, and `kill(signal?)` (sends `SIGTERM` by default and waits for the exit).
- **`LspTestError.LspTestError`** (`./testing`) — `reason: "StreamEnded" | "InvalidFrame" | "NotJsonRpc" | "TimedOut"`, `message`, optional `stderr` and `stdout`. **`message` never carries what the server wrote**: `StreamEnded` names the exit code (a stream that ends inside a frame lands here too, with the frame rule and offset), `InvalidFrame` the frame rule and byte offset, `TimedOut` the step the probe was waiting on. The server's stderr (`StreamEnded`, `TimedOut`) is on `stderr`, and the offending bytes (`InvalidFrame`, a stream ending inside a frame, JSON-quoted) or the body (`NotJsonRpc`) on `stdout`. `messageWithOutput()` is the message, then `:` and a newline and the last 2000 characters of `stderr`, or of `stdout` when stderr is blank: use it in a test's failure message. The `effected.lsp.LspProbe.initialize` span ends with an empty token for the result and the failure stripped of `stderr` and `stdout`; the caller receives both whole.

## Usage

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { LspProbe } from "@effected/lsp/testing";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

it.live("the installed language server boots", () =>
  Effect.gen(function* () {
    const probe = yield* LspProbe.initialize(
      ChildProcess.make("my-lsp", ["--stdio"], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" } }),
    );
    assert.isUndefined(probe.response.error);
    assert.strictEqual(probe.exitCode, 0);
    assert.strictEqual(probe.stderr, "");
  }).pipe(Effect.provide(NodeServices.layer)),
);
```

## Gotchas

- **`runMain` reports a failed program on stdout.** Its report runs outside every `Effect.provide` the program applies, so `Effect.provide(Layer.succeed(References.LogToStderr, true))` inside the program does not reach it, and a layer that fails to build (a missing `HOME`) prints onto the wire. Wrap the program in `LspStdio.launch`.
- **A code-0 exit never ends a stdio server on its own.** `runMain` leaves it to the event loop, and a server reading stdin (through `NodeStdio`, or `vscode-languageserver` under `--clientProcessId`) never drains while the editor holds the pipe open after `exit`. Use `LspStdio.makeTeardown(process)`, which exits explicitly.
- **`LogToStderr` does not reach every logger.** Effect's default logger and `Logger.consolePretty` honour it; `Logger.consoleJson`, `consoleLogFmt` and `consoleStructured` write through `console.log` regardless. Wrap a formatter in `Logger.withConsoleError`.

- **Run the probe and `LspProcess` waits under `it.live`.** Its timeout (default 30 seconds, over the whole exchange) reads `Clock`; under `it.effect`'s virtual clock it never fires, and a hung server hangs the test to vitest's own timeout.
- **A server that stops only at stdin EOF fails `TimedOut` — on purpose.** The specification makes the server exit on `exit`, and an editor never closes the pipe first, so such a server hangs in use. Do not "fix" the test by closing stdin.
- **An explicit `env` replaces the child's whole environment.** A server that resolves XDG or home directories needs `HOME` passed through; without it, a real `vscode-languageserver` bin (okfit's `okfit-lsp`) fails at launch, and its launch report lands on stdout — so the probe reports `StreamEnded` with the report in the frame excerpt and an empty stderr.
- **Never hand-roll `Content-Length` from `body.length`.** It is right for ASCII and wrong by one per extra byte of every multi-byte character; the server then reads into the next frame and the failure surfaces far from the cause.
- **Compare documents by path, never by the client's URI string.** Clients spell one file several ways (`file:///C:/a`, `file:///c%3A/a`, `file:///c:/a`); `LspUri.toPath` answers the same path for all of them.
- **Nothing in the kit may depend on this package except an application.** It is a front-end sibling of `@effected/mcp-kit` and `@effected/cli-kit`, and it builds no process guard (that is `@effected/kit`'s `./guard`, which composes with `LspStdio`: call `markConnected` from inside the program once the transport is up).
