# @effected/lsp

## 0.17.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.17.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.17.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.16.0

### Features

#### Ask the client to watch files with `LspWatchedFiles`

- `LspWatchedFiles.registration(capabilities, { id, watchers })` builds the dynamic registration of `workspace/didChangeWatchedFiles`, for a server that needs changes to files outside the workspace. It gives the `register` and `unregister` requests to send, or fails with the capability the client did not declare.

```ts
const registration = LspWatchedFiles.registration(params.capabilities, {
  id: "shared-config",
  watchers: [{ globPattern: { baseUri: LspUri.fromPath("/etc/acme"), pattern: "*.toml" } }],
});
if (Result.isSuccess(registration)) {
  const { method, params } = registration.success.register;
  // send after the client's `initialized`
}
```

- `LspWatchedFilesUnsupported.capability` is `"dynamicRegistration"`, or `"relativePatternSupport"` when a watcher has a base URI and the client takes string globs only. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.15.0

### Features

- `LspHandshakeOptions` accepts `workspaceFolders`, sent as `initialize`'s `workspaceFolders` as an editor such as VS Code sends them, and omitted from the request unless given. Omitted tells the server the client does not support workspace folders, `null` that it supports them but has none open, and an array the folders open. Each is an `LspWorkspaceFolder`, a new export with `uri` and `name`

### Bug Fixes

- The `error.type` a failed handler records on its trace span falls back to the error's class name when reading its `_tag` throws, where it used to record `_OTHER` [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.14.0

### Breaking Changes

#### `LspTestFailure.message` no longer carries what the server wrote

- For every `reason`, `StreamEnded`, `InvalidFrame`, `NotJsonRpc` and `TimedOut`, the server's output moves off `message` and onto two new optional fields. A message is what a span, a log line or a test report renders, and a server's stderr can quote paths and file contents.

- `stderr` holds what the server wrote to stderr: all of it when the probe waited for the server to exit, the text so far otherwise. It is absent when the server wrote nothing.

- `stdout` holds the stdout bytes the failure is about: the start of the offending frame for `InvalidFrame` or a `StreamEnded` that ended inside a frame, and the body for `NotJsonRpc`.

- The message names the step, the exit code or the frame rule and byte offset, without the output.

- `messageWithOutput()` renders the message followed by the last 2000 characters of `stderr`, or of `stdout` when stderr is blank, for a test report or a log line you choose to put the output in.

- **Migration:** a test that matched the server's stderr or the frame excerpt in `failure.message` must read `failure.stderr` or `failure.stdout`, or match on `failure.messageWithOutput()`.

### Features

#### `LspProcess` follows a server from handshake to signal

- The test tooling in `@effected/lsp/testing` gains what an end-to-end test of a spawned language server needs:

- `handshake(options?)` sends `initialize` (id 1), reads its response and sends `initialized` when it succeeded, then answers the response. A refused `initialize` is still a response, and no `initialized` is sent, so assert `response.error === undefined`. Use ids of 2 or more for your own requests.

- `connected` is an effect that answers whether the server has answered an `initialize` request without an error, whether the request was sent by `handshake` or by `send`. It is `false` until a reader has read that response.

- `pid` is the child's process id, for a signal `kill` does not send, such as one that does not end it.

- `kill(signal?)` sends a signal (`SIGTERM` by default) and waits for the child to exit. It waits with no time limit, so send only a signal the server ends on.

- `LspHandshakeOptions`, the `initialize` request's `rootUri`, `processId`, `capabilities` and `initializationOptions`, is exported. `LspProbeOptions` extends it, so the probe's options are unchanged. [#1682][#1682]

- The `effected.lsp.LspProbe.initialize` span ends with a stand-in: an empty token for the result, and an `LspTestFailure` without `stderr` and `stdout` for a failure. The caller still receives the whole result and the whole failure. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.13.0

### Features

#### `LspTrace`

- `LspTrace.request(method)` and `LspTrace.notification(method)` run a handler under one `server`-kind span per message: `effected.lsp.LspTrace.request` or `effected.lsp.LspTrace.notification`, with the method as its only attribute, `effected.lsp.method`. Every span the handler opens becomes a child of that message's span instead of a root of its own, and a crash guard that flushes on exit has an open span to flush.

- Both are dual: `handler(params).pipe(LspTrace.request(method))` or `LspTrace.request(handler(params), method)`

- Nothing from `params` is recorded, and no request id

- A handler failure or defect ends the span failed, with `error.type` set to the failure's `_tag`, else its class name, else `_OTHER`, never its message

- A cancelled request ends the span interrupted, with no `error.type`

- The kit owns no message loop, so the span only appears once your dispatcher wraps each handler in one of these. Run the dispatcher on a fiber that holds no process-long span, or the messages share a trace; `LspStdio.launch` opens none.

```ts
import { LspTrace } from "@effected/lsp";
import { Effect } from "effect";

declare const hover: (params: unknown) => Effect.Effect<unknown>;
declare const didOpen: (params: unknown) => Effect.Effect<void>;

const answerHover = (params: unknown) => hover(params).pipe(LspTrace.request("textDocument/hover"));
const onDidOpen = (params: unknown) => didOpen(params).pipe(LspTrace.notification("textDocument/didOpen"));
```

- Addresses #1616; the consumer still wraps its own handlers. [#1650][#1650]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.12.0

### Breaking Changes

#### Span names carry the `effected.lsp` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.lsp.Module.operation`: `LspFrame.decode` is now `effected.lsp.LspFrame.decode`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.lsp.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.11.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.10.0

### Features

- `LspEdit.replacement` builds the one minimal `TextEdit` that turns one version of a document into another, or `Option.none()` when they are identical. It supports the `utf-8`, `utf-16` and `utf-32` position encodings and never splits a surrogate pair or a `\r\n`.
- `LspEdit.workspace` wraps edits in a versioned `WorkspaceEdit` for one document.
- `LspPositionIndex` is a prebuilt index converting between UTF-16 offsets and LSP positions in the negotiated encoding, with `O(log n)` lookups. Out-of-range input clamps as the LSP specification describes; a non-integer throws a `RangeError`.

```ts
import { LspEdit } from "@effected/lsp";
import { Option } from "effect";

const edit = LspEdit.replacement(before, after, { encoding: "utf-8" });
const change = LspEdit.workspace(uri, version, Option.toArray(edit));
```

## 0.9.1

### Documentation

- `LspStdio.teardown` explains why it still ends the process itself: `NodeStdio` releases stdin once its last reader stops, but any handle the server does not own (a `--clientProcessId` liveness interval, a raw `process.stdin` listener) keeps a code-0 exit from ever draining

## 0.9.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.8.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.7.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.6.0

### Features

- `LspUri.toPath` and `LspUri.fromPath` convert file URIs to paths and back. `toPath` answers `Option.none()` for a non-file scheme or a URI that names no path on the platform, instead of throwing as `fileURLToPath` does. `fromPath` writes RFC 8089 URIs, dot segments never climb above a root, drive or UNC share, and the drive letter is lowercase both ways (#1127).

### Bug Fixes

#### Security

- Win32 device and stream paths are refused: `toPath` answers `None` and `fromPath` throws a `TypeError` for DOS device names (`CON` to `LPT9`, `CONIN$`, `CONOUT$`, any extension), a `:` after the drive (alternate data streams), and trailing dot or space segments. `\\??\` paths and non-hostname UNC servers are refused too.
- A `file://%6Cocalhost/a` host is no longer percent-decoded, so it answers `None`. `\\localhost\share` round-trips as `file:////localhost/share/x`. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.5.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.4.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.3.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.2.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.1.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.1.1

### Maintenance

- Republished to re-verify the package's npm trusted publishing setup. No code changes. [#986][#986]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#986]: https://github.com/spencerbeggs/effected/pull/986

## 0.1.0

### Features

#### Base-protocol framing

- `LspFrame` encodes and decodes Content-Length framed Language Server Protocol messages: `LspFrame.encode`, `LspFrame.decode` and `LspFrame.decodeStream`. Malformed frames fail with `LspFrameError`.

#### Stdio launcher for an Effect language server

- `LspStdio` is the `main.ts` of an Effect language server over stdio:

```ts
NodeRuntime.runMain(LspStdio.launch(serve), { teardown: LspStdio.teardown(process) })
```

- `LspStdio.launch` reports a failed server on stderr. Without it, `runMain` writes the report to stdout, the protocol wire, even when the program provides `LogToStderr`.
- `LspStdio.exitCode` applies the specification's rule to the `LspSessionEnd` your message loop returns: `exit` without a prior `shutdown` exits 1.
- `LspStdio.teardown` ends the process on `exit`. Otherwise a server whose stdin is still open never exits on its own.

#### Test clients for a language server bin

- The `@effected/lsp/testing` entry exports:

- `LspProbe.initialize`, which drives a server bin through `initialize`, `initialized`, `shutdown` and `exit` to prove it boots and exits cleanly.

- `LspProcess.spawn`, which drives a server bin message by message: `send`, `readUntilResponse`, `stderrUntil` for a report that lands later, and `assertOnlyFrames`, which proves stdout carried nothing but well-formed frames.

- Failures are reported as `LspTestFailure`. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944
