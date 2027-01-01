---
id: "0247"
title: "lsp: one namespace per module, the types lose the prefix their module says, and LspWatchedFiles.registration, LspEdit.workspace and LspStdio.teardown are renamed"
kind: breaking
shows: typed
applies:
  "@effected/lsp": ">=0.18.0"
detect: ["(^|[^A-Za-z0-9_.])(LspEditOptions|LspRange|LspTextEdit|LspTextDocumentEdit|LspWorkspaceEdit|LspFrameDecoded|LspFrameErrorCode|LspPositionEncoding|LspPosition|LspSessionEnd|LspExitHost|LspUriOptions|LspUriPlatform|LspFileWatcher|LspRelativePattern|LspWatchedFilesCapabilities|LspWatchedFilesRegistration|LspProbeOptions|LspProbeResult|LspHandshakeOptions|LspProcessStderrUntilOptions|LspWorkspaceFolder)([^A-Za-z0-9_]|$)", "(import|export).*[^A-Za-z0-9_]LspFrameError[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/lsp[\"']", "^[[:space:]]*(type[[:space:]]+)?LspFrameError([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(import|export).*[^A-Za-z0-9_]LspMessage[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/lsp/testing[\"']", "(^|[^A-Za-z0-9_])LspWatchedFiles\\.registration([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])LspEdit\\.workspace([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])LspStdio\\.teardown([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(LspMessage|LspPositionIndex|LspProcess)\\[", "(:|<|[|]|&|=|=>|[(])[[:space:]]*(LspMessage|LspPositionIndex|LspProcess)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_])(readonly|keyof|typeof|extends|implements|satisfies|instanceof|new)[[:space:]]+(LspMessage|LspPositionIndex|LspProcess)([^A-Za-z0-9_.]|$)", "([^A-Za-z0-9_*])(as|is)[[:space:]]+(LspMessage|LspPositionIndex|LspProcess)([^A-Za-z0-9_.[:space:]]|[[:space:]]+[^f[:space:]]|$)", ",[[:space:]]*(LspMessage|LspPositionIndex|LspProcess)[[:space:]]*[>|&]", "import\\([[:space:]]*[\"']@effected/lsp(/testing)?[\"']"]
exclude: ["*.md"]
---

- `@effected/lsp` exports eight namespaces, one per module, from the root and from the subpaths of the same names: `LspEdit`, `LspFrame`, `LspMessage`, `LspPositionIndex`, `LspStdio`, `LspTrace`, `LspUri` and `LspWatchedFiles`. `@effected/lsp/testing` exports `LspProbe`, `LspProcess` and `LspTestError`, which have no subpath. Check the names against the installed `.d.ts`.
- What each function does is unchanged, and so are the frames, the error messages, the span names and the instance members. Apart from the three error names of entries 0244 to 0246, so are the `_tag`s and the schema identifiers. A stored `LspFrameError` decodes as before.
- A class or type that a module is named after is inside it, so it takes both parts wherever it is a type, a schema or the right side of `instanceof`. Calls such as `LspFrame.encode(...)`, `LspStdio.launch(...)`, `LspTrace.request(...)`, `LspUri.toPath(...)`, `LspPositionIndex.make(...)`, `LspProbe.initialize(...)` and `LspProcess.spawn(...)` need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `LspEditOptions`, `LspRange`, `LspTextEdit`, `LspTextDocumentEdit`, `LspWorkspaceEdit` | `LspEdit.Options`, `.Range`, `.TextEdit`, `.TextDocumentEdit`, `.WorkspaceEdit` |
| `LspEdit.workspace` | `LspEdit.makeWorkspaceEdit` |
| `LspFrameDecoded`, `LspFrameErrorCode` | `LspFrame.Decoded`, `LspFrame.ErrorCode` |
| `LspFrameError` | the same name, in `LspFrame` |
| `LspMessage`, from the root or from `./testing` | `LspMessage.LspMessage`; `./testing` no longer exports it |
| `LspPositionIndex` (the class) | `LspPositionIndex.LspPositionIndex` |
| `LspPosition`, `LspPositionEncoding` | `LspPositionIndex.Position`, `LspPositionIndex.Encoding` |
| `LspStdio.teardown` | `LspStdio.makeTeardown`: pass `{ teardown: LspStdio.makeTeardown(process) }` to `runMain` |
| `LspSessionEnd`, `LspExitHost` | `LspStdio.SessionEnd`, `LspStdio.ExitHost` |
| `LspUriOptions`, `LspUriPlatform` | `LspUri.Options`, `LspUri.Platform` |
| `LspWatchedFiles.registration` | `LspWatchedFiles.registrationResult` |
| `LspFileWatcher`, `LspRelativePattern` | `LspWatchedFiles.FileWatcher`, `.RelativePattern` |
| `LspWatchedFilesCapabilities`, `LspWatchedFilesRegistration` | `LspWatchedFiles.Capabilities`, `.Registration` |
| `LspWatchedFilesUnsupported` | `LspWatchedFiles.LspWatchedFilesUnsupportedError`; its tag changed too, see entry 0245 |
| `LspProbeOptions`, `LspProbeResult` | `LspProbe.Options`, `LspProbe.Result` |
| `LspProcess` (the class) | `LspProcess.LspProcess` |
| `LspHandshakeOptions`, `LspProcessStderrUntilOptions`, `LspWorkspaceFolder` | `LspProcess.HandshakeOptions`, `.StderrUntilOptions`, `.WorkspaceFolder` |
| `LspTestFailure` | `LspTestError.LspTestError`; its tag changed too, see entry 0244 |

- The constructor of `LspPositionIndex.LspPositionIndex` is public in the types now. Keep building an index with `LspPositionIndex.make`.
- A package that emits declarations fails with `TS2883`, although its source is unchanged, where it exports something whose inferred type holds an `LspTestError`: `export const probed = LspProbe.initialize(command)`, or a function that returns `server.handshake()` or another read of an `LspProcess`. Annotate the export's type, and import the `LspTestError` namespace for the annotation. The import without the annotation is not a fix: it is unused, so `noUnusedLocals` reports it and an unused-import lint fix removes it.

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

- No pattern finds an import that names only namespaces whose calls did not change, such as `import { LspFrame, LspUri } from "@effected/lsp"`: it is correct as it is.
- No pattern finds: a class or type under an import alias (`LspProcess as Server` and then `: Server`); a class passed as a plain value after another argument, in an array literal or after `return`; a class alone on a line of a type written over several lines; `LspMessage` alone on a line of an import of several lines from `./testing`; `workspace`, `registration` or `teardown` destructured from its module; or a name read through a namespace import of an entry (`Lsp.LspFrameError`, now `Lsp.LspFrame.LspFrameError`). The typecheck reports each of these. In an untyped file, `LspWatchedFiles.registration`, `LspEdit.workspace` and `LspStdio.teardown` are `undefined` and a call throws.
- The patterns also match correct code that imports a class or a type by name from its subpath, such as `import type { LspMessage } from "@effected/lsp/LspMessage"` and then `: LspMessage`, and any type of your own or of another package with one of the old names. Leave such a hit. The last pattern finds a dynamic `import()` of an entry: what it destructures is now a namespace.
- No other package of the kit exports these names, so a consumer holds them through `@effected/lsp` alone.
- A test that replaces `LspStdio.launch` or another of these functions with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/lsp/LspStdio", { spy: true })`. The modules behind `./testing` have no subpath to mock.
- Under esbuild, import the module subpath to drop the members you do not use: framing a message from `@effected/lsp/LspFrame` takes a tenth of what it takes from the root.
